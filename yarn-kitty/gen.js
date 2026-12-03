// Yarn Kitty level generator: random one-line path through every square,
// numbered yarn balls along it, then clues added until there is exactly one answer.
// Shared by index.html (inlined at build) and the node tests.
(function (root) {
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const nbCache = {};
  function neighbors(n) {
    if (nbCache[n]) return nbCache[n];
    const out = [];
    for (let i = 0; i < n * n; i++) {
      const x = i % n, y = (i / n) | 0, a = [];
      if (y > 0) a.push(i - n);
      if (x < n - 1) a.push(i + 1);
      if (y < n - 1) a.push(i + n);
      if (x > 0) a.push(i - 1);
      out.push(a);
    }
    return (nbCache[n] = out);
  }

  // Random Hamiltonian path by "backbite" moves, starting from a snake.
  function hamPath(n, r) {
    let p = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) p.push(y * n + (y % 2 ? n - 1 - x : x));
    const nb = neighbors(n), iters = n * n * n * 10;
    for (let it = 0; it < iters; it++) {
      if (r() < 0.5) p.reverse();
      const h = p[0], opts = nb[h], c = opts[(r() * opts.length) | 0];
      const idx = p.indexOf(c);
      if (idx <= 1) continue;
      p = p.slice(0, idx).reverse().concat(p.slice(idx));
    }
    return p;
  }

  // Count answers (up to `limit`). clueAt[cell] = number (0 = none), K = last number.
  function solve(n, clueAt, K, limit, budget) {
    const N = n * n, nb = neighbors(n), vis = new Uint8Array(N), path = new Array(N);
    const start = clueAt.indexOf(1), endCell = clueAt.indexOf(K), stack = new Int16Array(N), seen = new Uint8Array(N);
    const sols = []; let nodes = 0;
    function ok(head, cnt) {
      // every unvisited square still reachable from the head
      seen.fill(0); let sp = 0, reach = 0; stack[sp++] = head; seen[head] = 1;
      while (sp) {
        const u = stack[--sp], a = nb[u];
        for (let j = 0; j < a.length; j++) { const v = a[j]; if (!vis[v] && !seen[v]) { seen[v] = 1; reach++; stack[sp++] = v; } }
      }
      if (reach !== N - cnt) return false;
      // no dead ends except the final number
      for (let u = 0; u < N; u++) {
        if (vis[u] || u === endCell) continue;
        let d = 0; const a = nb[u];
        for (let j = 0; j < a.length; j++) { const v = a[j]; if (!vis[v] || v === head) d++; }
        if (d < 2) return false;
      }
      return true;
    }
    function dfs(head, cnt, next) {
      if (sols.length >= limit || ++nodes > budget) return;
      if (cnt === N) { sols.push(path.slice()); return; }
      const a = nb[head];
      for (let j = 0; j < a.length; j++) {
        const v = a[j];
        if (vis[v]) continue;
        const c = clueAt[v];
        if (c && (c !== next || (c === K && cnt + 1 < N))) continue;
        vis[v] = 1; path[cnt] = v;
        if (ok(v, cnt + 1)) dfs(v, cnt + 1, c ? next + 1 : next);
        vis[v] = 0;
        if (sols.length >= limit || nodes > budget) return;
      }
    }
    vis[start] = 1; path[0] = start;
    dfs(start, 1, 2);
    return { sols, timeout: nodes > budget, nodes };
  }

  function makeLevel(n, seed, baseClues) {
    const r = rng(seed), N = n * n, p = hamPath(n, r);
    const idx = new Set([0, N - 1]);
    for (let i = 1; i < baseClues - 1; i++) {
      const at = Math.round((i * (N - 1)) / (baseClues - 1) + (r() - 0.5) * (N / baseClues) * 0.6);
      idx.add(Math.min(N - 2, Math.max(1, at)));
    }
    const test = (set) => {
      const sorted = [...set].sort((a, b) => a - b), clueAt = new Int8Array(N);
      sorted.forEach((pi, k) => (clueAt[p[pi]] = k + 1));
      return solve(n, clueAt, sorted.length, 2, 250000);
    };
    // 1) add numbers until only one answer is left, each one chosen to rule out the other answer found
    for (let guard = 0; guard < 80; guard++) {
      const res = test(idx);
      if (res.sols.length === 1 && !res.timeout) break;
      const alt = res.sols.find((s) => s.some((c, i) => c !== p[i]));
      const cand = [];
      if (alt) {
        const isClue = new Uint8Array(N); idx.forEach((pi) => (isClue[p[pi]] = 1));
        const altPos = new Int16Array(N); alt.forEach((c, j) => (altPos[c] = j));
        const altGap = new Int16Array(N); let g = 0;
        alt.forEach((c) => { altGap[c] = g; if (isClue[c]) g++; });
        let tg = 0;
        for (let i = 0; i < N; i++) {
          if (isClue[p[i]]) { tg++; continue; }
          if (altGap[p[i]] !== tg) cand.push(i);
        }
      }
      const i = cand.length ? cand[(r() * cand.length) | 0] : (() => { let j; do j = 1 + ((r() * (N - 2)) | 0); while (idx.has(j)); return j; })();
      idx.add(i);
    }
    // 2) take away every number that isn't needed
    const interior = [...idx].filter((i) => i !== 0 && i !== N - 1);
    for (let k = interior.length - 1; k > 0; k--) { const j = (r() * (k + 1)) | 0; [interior[k], interior[j]] = [interior[j], interior[k]]; }
    for (const i of interior) {
      idx.delete(i);
      const res = test(idx);
      if (!(res.sols.length === 1 && !res.timeout)) idx.add(i);
    }
    const clues = [...idx].sort((a, b) => a - b).map((pi) => p[pi]);
    return { n, path: p, clues };
  }

  // Level ladder: 3 tiny, then 5x5, 6x6, 7x7.
  const LEVELS = 60;
  function levelSpec(i) {
    if (i < 3) return { n: 4, clues: 4 };
    if (i < 12) return { n: 5, clues: 5 };
    if (i < 27) return { n: 6, clues: 6 };
    return { n: 7, clues: i < 40 ? 7 : 6 };
  }
  function level(i) { const s = levelSpec(i); return makeLevel(s.n, 1009 + i * 7919, s.clues); }
  function daily(ymd) { return makeLevel(6, ymd * 31 + 17, 6); }

  root.YK = { rng, hamPath, solve, makeLevel, level, daily, LEVELS, levelSpec, neighbors };
})(typeof window !== 'undefined' ? window : globalThis);
