/**
 * Append-only experiment journal.
 *
 * The journal is the runtime source of truth for a project; the in-memory
 * index is a pure fold over it and can always be rebuilt. Records are never
 * rewritten in place: annotations, run state changes and Notes sync are new
 * events.
 */
import path from 'node:path';
import { ErrorCode, MilestoneError } from '../shared/errors.js';
import { canonicalJson, sha256, writeFileAtomic } from './fsutil.js';

export const JOURNAL_VERSION = 1;

/** Inodes can be reused, and a journal can also be truncated in place. */
export async function journalStamp(fs, file) {
  try {
    const { dev, ino, size, birthtimeNs, mtimeNs, ctimeNs } = await fs.stat(file, { bigint: true });
    return `${dev}:${ino}:${size}:${birthtimeNs}:${mtimeNs}:${ctimeNs}`;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

/**
 * @typedef {{ journal_version: number, seq: number, event_id: string, type: string,
 *   occurred_at: string, repo_id: string, payload: Record<string, unknown> }} JournalEvent
 */

export class Journal {
  /**
   * @param {{ fs: import('node:fs/promises'), dir: string, repoId: string }} options
   */
  constructor({ fs, dir, repoId }) {
    this.fs = fs;
    this.dir = dir;
    this.file = path.join(dir, 'records.jsonl');
    this.repoId = repoId;
    /** @type {JournalEvent[]} */
    this.events = [];
    /** @type {Promise<unknown>} */
    this.chain = Promise.resolve();
    /** @type {string | null} */
    this.fileStamp = null;
    this.warnings = [];
  }

  static async open(options) {
    const journal = new Journal(options);
    await journal.load();
    return journal;
  }

  async load() {
    let text = '';
    try {
      this.fileStamp = await journalStamp(this.fs, this.file);
      if (this.fileStamp !== null) text = await this.fs.readFile(this.file, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.fileStamp = null;
    }
    const lines = text.split('\n');
    /** @type {string[]} */
    const good = [];
    let corrupted = 0;
    for (const line of lines) {
      if (line.trim() === '') continue;
      try {
        const parsed = JSON.parse(line);
        if (typeof parsed.seq !== 'number' || typeof parsed.type !== 'string') throw new Error('bad envelope');
        this.events.push(parsed);
        good.push(line);
      } catch {
        corrupted += 1;
      }
    }
    this.events.sort((a, b) => a.seq - b.seq);
    if (corrupted > 0) {
      const quarantine = `${this.file}.corrupt-${Date.now()}`;
      await this.fs.writeFile(quarantine, `${lines.slice(good.length).join('\n')}\n`, 'utf8');
      this.warnings.push({
        code: 'JOURNAL_TRUNCATED',
        message: `${corrupted} unreadable journal line(s) were isolated to ${path.basename(quarantine)}`,
      });
    }
  }

  get lastSeq() {
    return this.events.length === 0 ? 0 : this.events[this.events.length - 1].seq;
  }

  /**
   * Append one event; concurrent callers are serialized so `seq` stays dense.
   *
   * @param {string} type
   * @param {Record<string, unknown>} payload
   */
  append(type, payload) {
    const run = async () => {
      const seq = this.lastSeq + 1;
      const event = {
        journal_version: JOURNAL_VERSION,
        seq,
        event_id: `evt_${seq.toString(36)}_${Date.now().toString(36)}`,
        type,
        occurred_at: new Date().toISOString(),
        repo_id: this.repoId,
        payload,
      };
      const line = `${JSON.stringify(event)}\n`;
      await this.fs.mkdir(this.dir, { recursive: true });
      await this.fs.appendFile(this.file, line, 'utf8');
      this.fileStamp = await journalStamp(this.fs, this.file).catch(() => null);
      this.events.push(event);
      return event;
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** Replace the whole journal atomically (used by import/reset flows). */
  async rewrite(events) {
    const text = events.map((event) => JSON.stringify(event)).join('\n');
    await writeFileAtomic(this.fs, this.file, text === '' ? '' : `${text}\n`);
    this.events = [...events];
  }

  /**
   * Fold the journal into the views the service and the panel read.
   *
   * @returns {{
   *   project: null | Record<string, any>,
   *   baseline: null | Record<string, any>,
   *   baselines: Record<string, any>[],
   *   records: Map<string, Record<string, any>>,
   *   annotations: Map<string, Record<string, any>[]>,
   *   runs: Map<string, Record<string, any>>,
   *   warnings: string[],
   * }}
   */
  index() {
    /** @type {Map<string, any>} */
    const records = new Map();
    /** @type {Map<string, any[]>} */
    const annotations = new Map();
    /** @type {Map<string, any>} */
    const runs = new Map();
    let project = null;
    let baseline = null;
    /** @type {Record<string, any>[]} */
    const baselines = [];

    for (const event of this.events) {
      const payload = event.payload ?? {};
      switch (event.type) {
        case 'project.initialized':
          project = { ...payload, initializedAt: event.occurred_at };
          break;
        case 'baseline.locked':
          baseline = { ...payload, lockedAt: event.occurred_at };
          baselines.push(baseline);
          break;
        case 'run.started':
          runs.set(payload.run_id, { ...payload, status: 'running' });
          break;
        case 'run.finished': {
          const current = runs.get(payload.run_id) ?? { run_id: payload.run_id };
          runs.set(payload.run_id, {
            ...current,
            ...payload,
            status: payload.status,
            finishedAt: event.occurred_at,
          });
          break;
        }
        case 'record.committed': {
          const record = payload.record ?? payload;
          records.set(record.record_id, record);
          const run = runs.get(record.run?.run_id);
          if (run) runs.set(record.run.run_id, { ...run, status: 'succeeded', record_id: record.record_id });
          break;
        }
        case 'annotation.added': {
          const list = annotations.get(payload.record_id) ?? [];
          list.push({ ...payload, addedAt: event.occurred_at });
          annotations.set(payload.record_id, list);
          break;
        }
        default:
          break;
      }
    }
    return { project, baseline, baselines, records, annotations, runs, warnings: [...this.warnings] };
  }

  /**
   * Full record with annotations attached and a content hash.
   *
   * @param {Record<string, any>} record
   * @param {Record<string, any>[]} [notes]
   */
  static finalizeRecord(record, notes = []) {
    const observations = notes.filter((note) => note.kind !== 'hypothesis');
    const merged = {
      ...record,
      agent_notes: {
        hypothesis: record.agent_notes?.hypothesis ?? null,
        observation: observations.length > 0 ? observations[observations.length - 1].text : null,
        observations: observations.map((note) => ({ text: note.text, addedAt: note.addedAt })),
      },
    };
    const { record_hash: _ignored, ...unsigned } = merged;
    return { ...merged, record_hash: sha256(canonicalJson(unsigned)) };
  }

  static requireInitialized(index) {
    if (!index.project) {
      throw new MilestoneError(ErrorCode.NOT_INITIALIZED, 'This project has no Milestone schema yet', {
        hint: 'Call milestone_init_project first',
      });
    }
  }
}
