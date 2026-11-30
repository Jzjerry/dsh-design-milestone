/**
 * Deterministic math expression engine for derived metrics and constraints.
 *
 * A hand-written tokenizer/parser keeps the evaluator closed: there is no
 * `eval`, no `Function`, no property access and no string literals, so an
 * expression stored in `schema.json` cannot reach the host runtime.
 */
import { ErrorCode, MilestoneError } from '../shared/errors.js';

const FUNCTIONS = {
  min: (...args) => (args.length === 0 ? NaN : Math.min(...args)),
  max: (...args) => (args.length === 0 ? NaN : Math.max(...args)),
  abs: (x) => Math.abs(x),
  sqrt: (x) => (x < 0 ? NaN : Math.sqrt(x)),
  log: (x) => (x <= 0 ? NaN : Math.log(x)),
  log10: (x) => (x <= 0 ? NaN : Math.log10(x)),
  exp: (x) => Math.exp(x),
  pow: (a, b) => a ** b,
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
};

const COMPARATORS = new Set(['>=', '<=', '==', '!=', '>', '<']);

/** Names that must never resolve, even if a schema tries to reference them. */
const RESERVED_IDENTIFIERS = new Set([
  'constructor',
  'prototype',
  'this',
  'globalThis',
  'process',
  'require',
  'import',
  'eval',
  'Function',
]);

/**
 * @typedef {{ kind: 'num', value: number }
 *   | { kind: 'ident', name: string }
 *   | { kind: 'unary', op: string, operand: Node }
 *   | { kind: 'binary', op: string, left: Node, right: Node }
 *   | { kind: 'call', name: string, args: Node[] }} Node
 */

/**
 * @param {string} source
 * @returns {{ ast: Node, deps: string[], isPredicate: boolean }}
 */
export function compileExpression(source) {
  if (typeof source !== 'string' || source.trim() === '') {
    throw invalid(source, 'expression is empty');
  }
  if (source.length > 512) {
    throw invalid(source, 'expression exceeds 512 characters');
  }
  const parser = new Parser(source);
  const ast = parser.parse();
  parser.expectEnd();
  const deps = new Set();
  let isPredicate = false;
  visit(ast, (node) => {
    if (node.kind === 'ident') {
      if (Object.hasOwn(FUNCTIONS, node.name)) {
        throw invalid(source, `function '${node.name}' must be called with parentheses`);
      }
      if (RESERVED_IDENTIFIERS.has(node.name) || node.name.startsWith('__')) {
        throw invalid(source, `identifier '${node.name}' is reserved`);
      }
      deps.add(node.name);
    }
    if (node.kind === 'binary' && COMPARATORS.has(node.op)) isPredicate = true;
  });
  return { ast, deps: [...deps].sort(), isPredicate };
}

/**
 * Evaluate a compiled expression. Returns `null` instead of throwing for
 * arithmetic domains errors (division by zero, negative sqrt) so that one bad
 * formula cannot erase an otherwise valid record.
 *
 * @param {{ ast: Node }} compiled
 * @param {(name: string) => number | null | undefined} lookup
 * @returns {number | boolean | null}
 */
export function evaluateExpression(compiled, lookup) {
  try {
    const value = evaluate(compiled.ast, lookup);
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    return value;
  } catch {
    return null;
  }
}

function evaluate(node, lookup) {
  switch (node.kind) {
    case 'num':
      return node.value;
    case 'ident': {
      const value = lookup(node.name);
      if (typeof value !== 'number' || !Number.isFinite(value)) return Number.NaN;
      return value;
    }
    case 'unary': {
      const value = evaluate(node.operand, lookup);
      if (node.op === '!') return !truthy(value);
      if (typeof value !== 'number') return Number.NaN;
      return node.op === '-' ? -value : value;
    }
    case 'call': {
      const fn = FUNCTIONS[node.name];
      if (!fn) throw invalid(node.name, 'unknown function');
      const args = node.args.map((arg) => evaluate(arg, lookup));
      if (args.some((value) => typeof value !== 'number')) return Number.NaN;
      return fn(...args);
    }
    case 'binary': {
      if (node.op === '&&' || node.op === '||') {
        const left = truthy(evaluate(node.left, lookup));
        if (node.op === '&&' && !left) return false;
        if (node.op === '||' && left) return true;
        return truthy(evaluate(node.right, lookup));
      }
      const left = evaluate(node.left, lookup);
      const right = evaluate(node.right, lookup);
      if (COMPARATORS.has(node.op)) {
        if (typeof left !== 'number' || typeof right !== 'number') return false;
        switch (node.op) {
          case '>=': return left >= right;
          case '<=': return left <= right;
          case '>': return left > right;
          case '<': return left < right;
          case '==': return left === right;
          case '!=': return left !== right;
          default: return false;
        }
      }
      if (typeof left !== 'number' || typeof right !== 'number') return Number.NaN;
      switch (node.op) {
        case '+': return left + right;
        case '-': return left - right;
        case '*': return left * right;
        case '/': return right === 0 ? Number.NaN : left / right;
        case '%': return right === 0 ? Number.NaN : left % right;
        case '^': return left ** right;
        default: return Number.NaN;
      }
    }
    default:
      return Number.NaN;
  }
}

function truthy(value) {
  if (typeof value === 'boolean') return value;
  return typeof value === 'number' && value !== 0 && !Number.isNaN(value);
}

function invalid(source, reason) {
  return new MilestoneError(ErrorCode.FORMULA_INVALID, `Invalid expression: ${reason}`, { expression: source });
}

class Parser {
  constructor(source) {
    this.source = source;
    this.index = 0;
    this.tokens = tokenize(source);
    this.position = 0;
  }

  parse() {
    const node = this.parseOr();
    return node;
  }

  expectEnd() {
    if (this.position !== this.tokens.length) {
      throw invalid(this.source, `unexpected token '${this.tokens[this.position].value}'`);
    }
  }

  peek() {
    return this.tokens[this.position];
  }

  next() {
    const token = this.tokens[this.position];
    this.position += 1;
    return token;
  }

  match(...ops) {
    const token = this.peek();
    if (token && token.type === 'op' && ops.includes(token.value)) {
      this.position += 1;
      return token.value;
    }
    return null;
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.match('||')) {
      left = { kind: 'binary', op: '||', left, right: this.parseAnd() };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseComparison();
    while (this.match('&&')) {
      left = { kind: 'binary', op: '&&', left, right: this.parseComparison() };
    }
    return left;
  }

  parseComparison() {
    let left = this.parseAdditive();
    for (;;) {
      const op = this.match('>=', '<=', '==', '!=', '>', '<');
      if (!op) break;
      left = { kind: 'binary', op, left, right: this.parseAdditive() };
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    for (;;) {
      const op = this.match('+', '-');
      if (!op) break;
      left = { kind: 'binary', op, left, right: this.parseMultiplicative() };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    for (;;) {
      const op = this.match('*', '/', '%');
      if (!op) break;
      left = { kind: 'binary', op, left, right: this.parseUnary() };
    }
    return left;
  }

  parseUnary() {
    const op = this.match('-', '+', '!');
    if (op) {
      return { kind: 'unary', op, operand: this.parseUnary() };
    }
    return this.parsePower();
  }

  parsePower() {
    const base = this.parsePrimary();
    if (this.match('^')) {
      return { kind: 'binary', op: '^', left: base, right: this.parseUnary() };
    }
    return base;
  }

  parsePrimary() {
    const token = this.next();
    if (!token) throw invalid(this.source, 'unexpected end of expression');
    if (token.type === 'number') return { kind: 'num', value: token.number };
    if (token.type === 'ident') {
      if (this.match('(')) {
        const args = [];
        if (!this.match(')')) {
          for (;;) {
            args.push(this.parseOr());
            if (this.match(')')) break;
            if (!this.match(',')) throw invalid(this.source, "expected ',' or ')' in argument list");
          }
        }
        if (!Object.hasOwn(FUNCTIONS, token.value)) {
          throw invalid(this.source, `unknown function '${token.value}'`);
        }
        return { kind: 'call', name: token.value, args };
      }
      return { kind: 'ident', name: token.value };
    }
    if (token.type === 'op' && token.value === '(') {
      const inner = this.parseOr();
      if (!this.match(')')) throw invalid(this.source, "expected ')'");
      return inner;
    }
    throw invalid(this.source, `unexpected token '${token.value}'`);
  }
}

function tokenize(source) {
  /** @type {{ type: 'number'|'ident'|'op', value: string, number?: number }[]} */
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
      i += 1;
      continue;
    }
    if (char >= '0' && char <= '9') {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
      if (!match) throw invalid(source, 'malformed number');
      tokens.push({ type: 'number', value: match[0], number: Number(match[0]) });
      i += match[0].length;
      continue;
    }
    if (char === '.' && /\d/.test(source[i + 1] ?? '')) {
      const match = /^\.\d+(?:[eE][+-]?\d+)?/.exec(source.slice(i));
      tokens.push({ type: 'number', value: match[0], number: Number(match[0]) });
      i += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
      tokens.push({ type: 'ident', value: match[0] });
      i += match[0].length;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/%^(),!<>'.includes(char)) {
      tokens.push({ type: 'op', value: char });
      i += 1;
      continue;
    }
    throw invalid(source, `unsupported character '${char}'`);
  }
  return tokens;
}

function visit(node, callback) {
  callback(node);
  if (node.kind === 'unary') visit(node.operand, callback);
  else if (node.kind === 'binary') {
    visit(node.left, callback);
    visit(node.right, callback);
  } else if (node.kind === 'call') {
    for (const arg of node.args) visit(arg, callback);
  }
}

/**
 * Compile and topologically order derived metrics plus constraint expressions.
 *
 * @param {Record<string, { expr: string }>} derived
 * @param {readonly { id: string, expr: string, severity?: string }[]} constraints
 */
export function compileAll(derived, constraints) {
  const compiled = new Map();
  for (const [name, definition] of Object.entries(derived)) {
    compiled.set(name, compileExpression(definition.expr));
  }
  const constraintSpecs = constraints.map((constraint) => ({
    ...constraint,
    compiled: compileExpression(constraint.expr),
  }));

  const order = [];
  const state = new Map();
  const visitMetric = (name, stack) => {
    const current = state.get(name);
    if (current === 'done') return;
    if (current === 'visiting') {
      throw new MilestoneError(
        ErrorCode.FORMULA_INVALID,
        `Circular derived metric dependency: ${[...stack, name].join(' -> ')}`,
      );
    }
    const expression = compiled.get(name);
    if (!expression) return;
    state.set(name, 'visiting');
    for (const dep of expression.deps) visitMetric(dep, [...stack, name]);
    state.set(name, 'done');
    order.push(name);
  };
  for (const name of compiled.keys()) visitMetric(name, []);

  return { compiled, constraintSpecs, order };
}
