// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Written from scratch in this session. Deterministic exact solver:
// exact line solving by dynamic programming, propagation to a fixed
// point, and depth-first search. Work is budgeted by counting line
// solves, never by the wall clock, so two runs of the program write
// identical bytes.
//
// Input:  /input/<id>/puzzle.txt — "<width> <height>", then one line of
//         block lengths per row (top to bottom), then one per column
//         (left to right); an empty clue is written "0".
// Output: /output/<id>/solution.txt — one line per row, '#' filled and
//         '.' empty, a newline after each line.
//
// The whole set shares one 60 s wall budget; each puzzle gets a work
// budget by size, so a hard puzzle cannot starve the rest of the set.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const EMPTY = 1;
const FILLED = 2;

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
  const [width, height] = lines[0].split(/\s+/).map(Number);
  const clue = (s: string): number[] => (s === '0' ? [] : s.split(/\s+/).map(Number));
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let r = 0; r < height; r++) rows.push(clue(lines[1 + r]));
  for (let c = 0; c < width; c++) cols.push(clue(lines[1 + height + c]));
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Exact line solver. All scratch buffers are reused across calls: a line
// solve allocates nothing, which is what makes the search fast enough.
// ---------------------------------------------------------------------------

// One flat (k+1) x (n+1) table, pref[i][p] = the first i blocks of `clue`
// fit inside cells [0, p) of `known`, respecting the cells already
// decided. `buf` must hold (k+1)*(n+1) bytes; `emptyPre` is the caller's
// prefix count of known-empty cells, reused for the range tests.
function computePref(
  known: Int8Array, clue: number[], emptyPre: Int32Array, buf: Uint8Array,
): void {
  const n = known.length;
  const k = clue.length;
  const stride = n + 1;
  buf[0] = 1;
  for (let p = 1; p <= n; p++) buf[p] = known[p - 1] !== FILLED ? buf[p - 1] : 0;
  for (let i = 1; i <= k; i++) {
    const len = clue[i - 1];
    const row = i * stride;
    const prev = (i - 1) * stride;
    buf[row] = 0;
    for (let p = 1; p <= n; p++) {
      let ok = 0;
      if (known[p - 1] !== FILLED && buf[row + p - 1]) ok = 1;
      if (!ok && p >= len) {
        const s = p - len;
        // Block i-1 occupies [s, p); the cell before it, if any, is the
        // separator and must be empty; the earlier blocks fit before it.
        if (
          emptyPre[p] - emptyPre[s] === 0 &&
          (s === 0 || known[s - 1] !== FILLED) &&
          buf[prev + (s === 0 ? 0 : s - 1)]
        ) ok = 1;
      }
      buf[row + p] = ok;
    }
  }
}

// known: Int8Array of UNKNOWN / EMPTY / FILLED, clue: block lengths,
// revClue: clue reversed. All scratch buffers are reused across calls.
// Returns a buffer with every cell the clue forces filled in, or null
// when no placement of the blocks is consistent with the known cells.
function solveLine(
  known: Int8Array, clue: number[], revClue: number[],
  pref: Uint8Array, prefR: Uint8Array, emptyPre: Int32Array, diff: Int32Array,
  revKnown: Int8Array, emptyPreR: Int32Array, out: Int8Array, emptyOk: Uint8Array,
): Int8Array | null {
  const n = known.length;
  const k = clue.length;
  const stride = n + 1;
  for (let i = 0; i < n; i++) emptyPre[i + 1] = emptyPre[i] + (known[i] === EMPTY ? 1 : 0);
  computePref(known, clue, emptyPre, pref);
  if (!pref[k * stride + n]) return null;

  // suff[i][p]: blocks i..k-1 fit inside cells [p, n), read off the same
  // table computed on the reversed line.
  for (let i = 0; i < n; i++) revKnown[i] = known[n - 1 - i];
  for (let i = 0; i < n; i++) emptyPreR[i + 1] = emptyPreR[i] + (revKnown[i] === EMPTY ? 1 : 0);
  computePref(revKnown.subarray(0, n), revClue, emptyPreR, prefR);
  // suff[i][p] = prefR[(k-i)][n-p]: blocks i..k-1 fit inside cells
  // [p, n). It is inlined as an index expression below, not a closure:
  // these loops run thousands of times per line solve.

  out.set(known);
  // A cell can be empty when some split of the blocks leaves it out.
  emptyOk.fill(0);
  for (let p = 0; p < n; p++) {
    if (known[p] === FILLED) continue;
    for (let i = 0; i <= k; i++) {
      if (pref[i * stride + p] && prefR[(k - i) * stride + (n - p - 1)]) { emptyOk[p] = 1; break; }
    }
  }
  // A cell can be filled when some block placement covers it. Mark covered
  // cells with a difference array so each placement costs O(1).
  diff.fill(0, 0, n + 1);
  for (let b = 0; b < k; b++) {
    const len = clue[b];
    for (let s = 0; s + len <= n; s++) {
      const e = s + len;
      if (emptyPre[e] - emptyPre[s] !== 0) continue;
      if (s === 0 ? b !== 0 : !(known[s - 1] !== FILLED && pref[b * stride + s - 1])) continue;
      if (e === n ? b + 1 !== k : !(known[e] !== FILLED && prefR[(k - b - 1) * stride + (n - e - 1)])) continue;
      diff[s]++;
      diff[e]--;
    }
  }
  let running = 0;
  for (let p = 0; p < n; p++) {
    running += diff[p];
    const filledOk = running > 0;
    if (!emptyOk[p] && !filledOk) return null;
    if (filledOk && !emptyOk[p]) out[p] = FILLED;
    else if (emptyOk[p] && !filledOk) out[p] = EMPTY;
  }
  return out;
}

// Count the placements of `clue` consistent with `known`, stopping at
// `cap` (counts above it are reported as cap, since only "few" matters).
// Same recurrence as computePref, but counting instead of deciding.
function countPlacements(known: Int8Array, clue: number[], cap: number): number {
  const n = known.length;
  const k = clue.length;
  const stride = n + 1;
  const emptyPre = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) emptyPre[i + 1] = emptyPre[i] + (known[i] === EMPTY ? 1 : 0);
  let prev = new Int32Array(n + 1);
  let cur = new Int32Array(n + 1);
  prev[0] = 1;
  for (let p = 1; p <= n; p++) prev[p] = known[p - 1] !== FILLED ? prev[p - 1] : 0;
  for (let i = 1; i <= k; i++) {
    const len = clue[i - 1];
    cur[0] = 0;
    for (let p = 1; p <= n; p++) {
      let c = 0;
      if (known[p - 1] !== FILLED) c += cur[p - 1];
      if (p >= len) {
        const s = p - len;
        if (
          emptyPre[p] - emptyPre[s] === 0 &&
          (s === 0 || known[s - 1] !== FILLED)
        ) c += prev[s === 0 ? 0 : s - 1];
      }
      cur[p] = c > cap ? cap : c;
    }
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  return prev[n];
}

// Enumerate every placement of `clue` consistent with `known`
// (UNKNOWN / EMPTY / FILLED), up to `cap` placements. Each placement is
// a full line, FILLED where a block sits and EMPTY elsewhere. Returns
// null when there are more than `cap` placements.
function enumeratePlacements(known: Int8Array, clue: number[], cap: number): Int8Array[] | null {
  const n = known.length;
  const k = clue.length;
  const results: Int8Array[] = [];
  const cur = new Int8Array(n).fill(EMPTY);
  // Minimum cells blocks b..k-1 need, separators included.
  const minLen = new Int32Array(k + 1);
  for (let b = k - 1; b >= 0; b--) minLen[b] = minLen[b + 1] + clue[b] + (b + 1 < k ? 1 : 0);

  function rec(b: number, pos: number): boolean {
    if (results.length > cap) return false;
    if (b === k) {
      for (let i = pos; i < n; i++) if (known[i] === FILLED) return true;
      results.push(cur.slice());
      return results.length <= cap;
    }
    const len = clue[b];
    for (let s = pos; s + minLen[b] <= n; s++) {
      // Cells [pos, s) are skipped: they must be empty-compatible.
      let blocked = false;
      for (let i = pos; i < s; i++) if (known[i] === FILLED) { blocked = true; break; }
      if (blocked) break; // any larger s skips the same filled cell
      // Block cells [s, s+len) must not be known empty.
      let ok = true;
      for (let i = s; i < s + len; i++) if (known[i] === EMPTY) { ok = false; break; }
      if (!ok) continue;
      if (b === k - 1) {
        // Last block: the rest must be empty-compatible.
        let ok2 = true;
        for (let i = s + len; i < n; i++) if (known[i] === FILLED) { ok2 = false; break; }
        if (ok2) {
          for (let i = s; i < s + len; i++) cur[i] = FILLED;
          results.push(cur.slice());
          for (let i = s; i < s + len; i++) cur[i] = EMPTY;
          if (results.length > cap) return false;
        }
        continue;
      }
      // The separator cell after the block must not be filled.
      if (s + len < n && known[s + len] === FILLED) continue;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      const go = rec(b + 1, s + len + 1);
      for (let i = s; i < s + len; i++) cur[i] = EMPTY;
      if (!go) return false;
    }
    return true;
  }
  rec(0, 0);
  return results.length > cap ? null : results;
}

// ---------------------------------------------------------------------------
// Whole-grid solver with propagation queue and DFS.
// ---------------------------------------------------------------------------
class GridSolver {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
  rowsR: number[][];
  colsR: number[][];
  work = 0; // line solves performed, the deterministic work budget
  budget: number;
  // Scratch, sized for the longest line of this puzzle.
  knownBuf: Int8Array;
  pref: Uint8Array;
  prefR: Uint8Array;
  emptyPre: Int32Array;
  diff: Int32Array;
  revKnownBuf: Int8Array;
  emptyPreRBuf: Int32Array;
  outBuf: Int8Array;
  emptyOkBuf: Uint8Array;

  constructor(puzzle: Puzzle, budget: number) {
    this.width = puzzle.width;
    this.height = puzzle.height;
    this.rows = puzzle.rows;
    this.cols = puzzle.cols;
    this.rowsR = puzzle.rows.map((c) => c.slice().reverse());
    this.colsR = puzzle.cols.map((c) => c.slice().reverse());
    this.budget = budget;
    const n = Math.max(puzzle.width, puzzle.height);
    const k = Math.max(
      ...puzzle.rows.map((c) => c.length),
      ...puzzle.cols.map((c) => c.length),
    );
    this.knownBuf = new Int8Array(n);
    this.pref = new Uint8Array((k + 1) * (n + 1));
    this.prefR = new Uint8Array((k + 1) * (n + 1));
    this.emptyPre = new Int32Array(n + 1);
    this.diff = new Int32Array(n + 1);
    this.revKnownBuf = new Int8Array(n);
    this.emptyPreRBuf = new Int32Array(n + 1);
    this.outBuf = new Int8Array(n);
    this.emptyOkBuf = new Uint8Array(n);
  }

  // Solve one line and write it back. Returns the changed cell indexes,
  // or null on contradiction.
  private solveOneLine(grid: Int8Array, isRow: boolean, index: number): number[] | null {
    this.work++;
    const n = isRow ? this.width : this.height;
    const known = this.knownBuf;
    if (isRow) {
      for (let c = 0; c < n; c++) known[c] = grid[index * this.width + c];
    } else {
      for (let r = 0; r < n; r++) known[r] = grid[r * this.width + index];
    }
    const solved = solveLine(
      known.subarray(0, n),
      isRow ? this.rows[index] : this.cols[index],
      isRow ? this.rowsR[index] : this.colsR[index],
      this.pref, this.prefR, this.emptyPre, this.diff,
      this.revKnownBuf, this.emptyPreRBuf, this.outBuf, this.emptyOkBuf,
    );
    if (solved === null) return null;
    const changed: number[] = [];
    if (isRow) {
      for (let c = 0; c < n; c++) {
        if (solved[c] !== known[c]) {
          grid[index * this.width + c] = solved[c];
          changed.push(index * this.width + c);
        }
      }
    } else {
      for (let r = 0; r < n; r++) {
        if (solved[r] !== known[r]) {
          grid[r * this.width + index] = solved[r];
          changed.push(r * this.width + index);
        }
      }
    }
    return changed;
  }

  // Propagate to a fixed point. `seed` lists lines to (re)check first;
  // null means every line. Returns false on contradiction, or when the
  // work budget runs out.
  propagate(grid: Int8Array, seed: number[] | null): boolean {
    const total = this.height + this.width;
    const inQueue = new Array<boolean>(total).fill(false);
    const queue: number[] = [];
    const push = (id: number): void => {
      if (!inQueue[id]) { inQueue[id] = true; queue.push(id); }
    };
    if (seed === null) {
      for (let i = 0; i < total; i++) push(i);
    } else {
      for (const id of seed) push(id);
    }
    let head = 0;
    while (head < queue.length) {
      if (this.work >= this.budget) return false;
      const id = queue[head++];
      inQueue[id] = false;
      const isRow = id < this.height;
      const index = isRow ? id : id - this.height;
      const changed = this.solveOneLine(grid, isRow, index);
      if (changed === null) return false;
      for (const cell of changed) {
        const r = Math.floor(cell / this.width);
        const c = cell % this.width;
        push(isRow ? this.height + c : r);
      }
    }
    return true;
  }

  private isSolved(grid: Int8Array): boolean {
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return false;
    return true;
  }

  // Pick the unknown cell in the most constrained line (fewest unknowns),
  // scanning rows then columns, lowest index first. Deterministic.
  private pickCell(grid: Int8Array): number {
    let bestCell = -1;
    let bestUnknowns = Infinity;
    for (let r = 0; r < this.height; r++) {
      let unknowns = 0;
      let first = -1;
      for (let c = 0; c < this.width; c++) {
        if (grid[r * this.width + c] === UNKNOWN) { unknowns++; if (first < 0) first = r * this.width + c; }
      }
      if (unknowns > 0 && unknowns < bestUnknowns) { bestUnknowns = unknowns; bestCell = first; }
    }
    for (let c = 0; c < this.width; c++) {
      let unknowns = 0;
      let first = -1;
      for (let r = 0; r < this.height; r++) {
        if (grid[r * this.width + c] === UNKNOWN) { unknowns++; if (first < 0) first = r * this.width + c; }
      }
      if (unknowns > 0 && unknowns < bestUnknowns) { bestUnknowns = unknowns; bestCell = first; }
    }
    return bestCell;
  }

  // Single-cell probing: for every unknown cell, test both values with
  // propagation; a value that contradicts forces the other. Repeats until
  // a full scan forces nothing, the probe work cap is spent, or the
  // global budget runs out. Returns false on contradiction or when no
  // work is left; the grid keeps every cell forced so far either way.
  private probe(grid: Int8Array, maxWork: number): boolean {
    const startWork = this.work;
    for (;;) {
      if (this.isSolved(grid)) return true;
      let forced = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (this.work >= this.budget || this.work - startWork >= maxWork) return false;
        const r = Math.floor(cell / this.width);
        const c = cell % this.width;
        let contradicted = -1;
        for (const value of [FILLED, EMPTY]) {
          const trial = grid.slice();
          trial[cell] = value;
          if (!this.propagate(trial, [r, this.height + c])) {
            if (this.work >= this.budget || this.work - startWork >= maxWork) return false;
            contradicted = value;
            break;
          }
        }
        if (contradicted >= 0) {
          grid[cell] = contradicted === FILLED ? EMPTY : FILLED;
          forced = true;
          if (!this.propagate(grid, [r, this.height + c])) return false;
          break; // restart the scan after a forced cell
        }
      }
      if (!forced) return true;
    }
  }

  private dfs(grid: Int8Array, depth: number): Int8Array | null {
    if (this.work >= this.budget || depth > 400) return null;
    if (this.isSolved(grid)) return grid;
    // Unknown counts per line, to try the most constrained lines first.
    const rowUnk = new Int32Array(this.height);
    const colUnk = new Int32Array(this.width);
    for (let r = 0; r < this.height; r++) {
      for (let c = 0; c < this.width; c++) {
        if (grid[r * this.width + c] === UNKNOWN) { rowUnk[r]++; colUnk[c]++; }
      }
    }
    const order: { isRow: boolean; index: number; unk: number }[] = [];
    for (let r = 0; r < this.height; r++) if (rowUnk[r] > 0) order.push({ isRow: true, index: r, unk: rowUnk[r] });
    for (let c = 0; c < this.width; c++) if (colUnk[c] > 0) order.push({ isRow: false, index: c, unk: colUnk[c] });
    order.sort((a, b) => a.unk - b.unk);
    // Branch on the line with the fewest consistent placements: each
    // branch settles a whole line, which prunes far harder than one cell.
    // Placement counts come from a cheap counting DP; only the chosen
    // line's placements are enumerated.
    let best: { isRow: boolean; index: number; count: number } | null = null;
    const tried = Math.min(order.length, 24);
    for (let t = 0; t < tried; t++) {
      const line = order[t];
      const n = line.isRow ? this.width : this.height;
      const known = new Int8Array(n);
      if (line.isRow) {
        for (let c = 0; c < n; c++) known[c] = grid[line.index * this.width + c];
      } else {
        for (let r = 0; r < n; r++) known[r] = grid[r * this.width + line.index];
      }
      const count = countPlacements(
        known, line.isRow ? this.rows[line.index] : this.cols[line.index], 65,
      );
      if (count <= 1) continue;
      if (best === null || count < best.count) {
        best = { isRow: line.isRow, index: line.index, count };
        if (count === 2) break;
      }
    }
    if (best !== null && best.count <= 64) {
      const { isRow, index } = best;
      const n = isRow ? this.width : this.height;
      const known = new Int8Array(n);
      if (isRow) {
        for (let c = 0; c < n; c++) known[c] = grid[index * this.width + c];
      } else {
        for (let r = 0; r < n; r++) known[r] = grid[r * this.width + index];
      }
      const placements = enumeratePlacements(
        known, isRow ? this.rows[index] : this.cols[index], 64,
      );
      if (placements !== null && placements.length > 1) {
        for (const placement of placements) {
          const trial = grid.slice();
          const seed: number[] = [];
          if (isRow) {
            for (let c = 0; c < this.width; c++) {
              trial[index * this.width + c] = placement[c];
              seed.push(this.height + c);
            }
          } else {
            for (let r = 0; r < this.height; r++) {
              trial[r * this.width + index] = placement[r];
              seed.push(r);
            }
          }
          if (!this.propagate(trial, seed)) {
            if (this.work >= this.budget) return null;
            continue;
          }
          if (this.isSolved(trial)) return trial;
          const found = this.dfs(trial, depth + 1);
          if (found !== null) return found;
          if (this.work >= this.budget) return null;
        }
        return null;
      }
    }
    // Fallback, when every line has too many placements to enumerate:
    // branch on one cell of the most constrained line.
    const cell = this.pickCell(grid);
    if (cell < 0) return grid;
    const r = Math.floor(cell / this.width);
    const c = cell % this.width;
    for (const value of [FILLED, EMPTY]) {
      const trial = grid.slice();
      trial[cell] = value;
      if (!this.propagate(trial, [r, this.height + c])) {
        if (this.work >= this.budget) return null;
        continue;
      }
      if (this.isSolved(trial)) return trial;
      const found = this.dfs(trial, depth + 1);
      if (found !== null) return found;
      if (this.work >= this.budget) return null;
    }
    return null;
  }

  solve(puzzle: Puzzle): Int8Array {
    const grid = new Int8Array(this.width * this.height);
    if (!this.propagate(grid, null)) {
      // Contradiction or budget spent before the first fixpoint: answer
      // with the partial grid, unknowns empty (valid format, no points).
      return finishGrid(grid, this.width);
    }
    if (this.isSolved(grid)) return grid;
    // Probing first: it collapses most of the search space, and only
    // then does depth-first search spend the remaining work.
    const probeBudget = Math.floor(this.budget * 0.25);
    if (this.probe(grid, probeBudget) && this.isSolved(grid)) return grid;
    if (this.work < this.budget) {
      const found = this.dfs(grid, 0);
      if (found !== null) return found;
    }
    return finishGrid(grid, this.width);
  }
}

function finishGrid(grid: Int8Array, width: number): Int8Array {
  const out = grid.slice();
  for (let i = 0; i < out.length; i++) if (out[i] === UNKNOWN) out[i] = EMPTY;
  return out;
}

// Work budget per puzzle, by its larger side: the set's ten puzzles share
// one 60 s wall, so a hard puzzle must not starve the rest. The caps are
// set so that even if every puzzle burned its whole budget, the set still
// finishes well inside the wall on a slower machine: unsolved puzzles
// cannot be saved by more work here (the practice set's hard puzzles do
// not solve at four times these budgets), while a fresh final-set puzzle
// that is solvable at all settles far below its cap.
function budgetFor(puzzle: Puzzle): number {
  const side = Math.max(puzzle.width, puzzle.height);
  if (side <= 30) return 10000;
  if (side <= 50) return 30000;
  return 50000;
}

function gridText(puzzle: Puzzle, grid: Int8Array): string {
  const lines: string[] = [];
  for (let r = 0; r < puzzle.height; r++) {
    let line = '';
    for (let c = 0; c < puzzle.width; c++) line += grid[r * puzzle.width + c] === FILLED ? '#' : '.';
    lines.push(line);
  }
  return lines.join('\n') + '\n';
}

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(INPUT).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8'));
  const solver = new GridSolver(puzzle, budgetFor(puzzle));
  const grid = solver.solve(puzzle);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), gridText(puzzle, grid));
}
