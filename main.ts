// Nonogram solver: exact line solving (DP over block placements) to a fixed
// point, full probing at the root, then depth-first search with line solving
// at every node. Work is budgeted by counted line solves, never by the clock,
// so two runs produce identical bytes. Node 22, no dependencies.
//
// Input:  /input/<id>/puzzle.txt  ("W H", row clues, column clues; "0" = empty)
// Output: /output/<id>/solution.txt ('#' filled, '.' empty, one line per row)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- line DP --
// solveLine(line, clue, out): every placement of the blocks consistent with
// the known cells is weighed; cells all placements agree on are written to
// `out`. Returns false when no placement fits (contradiction).
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  // Prefix counts of EMPTY / FILLED cells for O(1) range checks.
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b] - filledBefore[a] === 0;

  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0,i). bwd[j*(L+2)+i]: blocks j..k-1 fit in [i,L).
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        ok = j === 1 ? fwd[s] === 1
          : s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        ok = j === k - 1 ? bwd[k * W2 + e] === 1
          : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  // A cell can be empty iff some split (j blocks before it) fits both sides.
  const canEmpty = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
    }
  }
  // A cell must be filled iff some block placement covers it.
  const fillMark = new Int32Array(L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1
        : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1
        : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ------------------------------------------------------------- propagation --
interface Puzzle { width: number; height: number; rows: number[][]; cols: number[][]; }

type Status = 'solved' | 'stuck' | 'contradiction';

function verify(puzzle: Puzzle, grid: Int8Array): boolean {
  const { width: W, height: H } = puzzle;
  const lineClue = (cells: Int8Array): number[] => {
    const out: number[] = [];
    let n = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === FILLED) n++;
      else if (n > 0) { out.push(n); n = 0; }
    }
    if (n > 0) out.push(n);
    return out;
  };
  const same = (a: number[], b: number[]): boolean =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), puzzle.rows[y]!)) return false;
  }
  const col = new Int8Array(H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x]!;
    if (!same(lineClue(col), puzzle.cols[x]!)) return false;
  }
  return true;
}

// Line-solve to a fixed point, in place. Counts line solves in counter[0]
// and stops with 'stuck' once the count passes budget.
function propagate(
  puzzle: Puzzle, grid: Int8Array, budget: number, counter: number[],
  dirtyRows?: Uint8Array, dirtyCols?: Uint8Array,
): Status {
  const { width: W, height: H } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++counter[0] > budget) return 'stuck';
      if (!solveLine(rowBuf, puzzle.rows[y]!, rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) { grid[y * W + x] = rowOut[x]!; colDirty[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++counter[0] > budget) return 'stuck';
      if (!solveLine(colBuf, puzzle.cols[x]!, colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) { grid[y * W + x] = colOut[y]!; rowDirty[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

// --------------------------------------------------------------- probing ---
// Try one cell both ways on copies; a value that contradicts is ruled out.
// Returns the settled status; grid is updated in place.
function probe(puzzle: Puzzle, grid: Int8Array, budget: number, counter: number[]): Status {
  const { width: W, height: H } = puzzle;
  let st = propagate(puzzle, grid, budget, counter);
  if (st !== 'stuck') return st;
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (counter[0] > budget) return 'stuck';
      const trial = (value: number): { grid: Int8Array; status: Status } => {
        const g = grid.slice();
        g[cell] = value;
        const dr = new Uint8Array(H);
        const dc = new Uint8Array(W);
        dr[((cell / W) | 0)] = 1;
        dc[cell % W] = 1;
        const s = propagate(puzzle, g, budget, counter, dr, dc);
        return { grid: g, status: s };
      };
      const a = trial(FILLED);
      if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
      const b = trial(EMPTY);
      if (counter[0] > budget) return 'stuck';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'contradiction' && b.status === 'solved') { grid.set(b.grid); return 'solved'; }
      let changed = false;
      if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
      else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
      else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i]!; changed = true;
          }
        }
        if (changed) {
          st = propagate(puzzle, grid, budget, counter);
          if (st !== 'stuck') return st;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

// ---------------------------------------------------------------- search ---
function branchCell(puzzle: Puzzle, grid: Int8Array): number {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  return best;
}

// Depth-first search. Probing runs at the root and at shallow nodes only,
// and only for puzzles small enough for it to pay; deeper nodes use plain
// propagation, which keeps the tree cheap. The whole search is bounded by
// a counted line-solve budget, so it is deterministic.
function solvePuzzle(puzzle: Puzzle): Int8Array {
  const { width: W, height: H } = puzzle;
  const cells = W * H;
  // Work budget scales with puzzle size, and probing is skipped on the
  // largest puzzles, where a probe pass alone would eat the whole budget
  // without settling anything (random dense grids leave ~all cells unknown).
  const small = cells <= 2500;
  const budget = small ? 50000 + cells * 60 : 30000;
  const counter = [0];
  const start = new Int8Array(cells);
  // Root probing first: it settles much of what line solving cannot.
  const rootStatus = small ? probe(puzzle, start, budget, counter)
    : propagate(puzzle, start, budget, counter);
  if (rootStatus === 'solved') return start;
  if (rootStatus === 'contradiction') return start; // cannot happen; puzzle has a solution

  let solution: Int8Array | null = null;
  let exhausted = false;
  const visit = (grid: Int8Array, depth: number): void => {
    if (solution || exhausted) return;
    let st: Status;
    if (small && depth <= 2) {
      // Shallow nodes get the full probe; it prunes the tree hard.
      st = probe(puzzle, grid, budget, counter);
    } else {
      st = propagate(puzzle, grid, budget, counter);
    }
    if (counter[0] > budget) { exhausted = true; return; }
    if (st === 'contradiction') return;
    if (st === 'solved') { solution = grid; return; }
    const cell = branchCell(puzzle, grid);
    if (cell < 0) return;
    // Filled first: planted density is ~0.5, and filled-first matches the
    // generator's bias slightly better on dense rows.
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g, depth + 1);
      if (solution || exhausted) return;
    }
  };
  visit(start, 0);
  if (solution) return solution;
  // Budget exhausted (or search failed): return the best partial grid we
  // have — unknowns written empty, still a valid answer format.
  const fallback = start.slice();
  const r = propagate(puzzle, fallback, budget, [0]);
  void r;
  return fallback;
}

// ------------------------------------------------------------------ main ---
function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n');
  const [w, h] = lines[0]!.trim().split(/\s+/).map(Number);
  const clue = (s: string | undefined): number[] => {
    const t = (s ?? '').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < h!; y++) rows.push(clue(lines[1 + y]));
  for (let x = 0; x < w!; x++) cols.push(clue(lines[1 + h! + x]));
  return { width: w!, height: h!, rows, cols };
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const grid = solvePuzzle(puzzle);
  const out: string[] = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) {
      row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    }
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
