/* Dr.NORA – PDF study report (charts + statistics). Needs lib/jspdf, lib/jspdf-autotable, lib/jstat. */
(function () {
  const GROUPS = [
    { k: 'A', n: 'Group A', t: 'Hip strengthening', c: [245, 177, 26] },
    { k: 'B', n: 'Group B', t: 'Core stability', c: [34, 112, 143] },
    { k: 'C', n: 'Group C', t: 'Control (foot exercise)', c: [176, 77, 51] }];
  const OUT = [
    { k: 'dbF', sec: 'Dynamic balance', l: 'Front average deviation' },
    { k: 'dbB', sec: 'Dynamic balance', l: 'Back average deviation' },
    { k: 'dbL', sec: 'Dynamic balance', l: 'Left average deviation' },
    { k: 'dbR', sec: 'Dynamic balance', l: 'Right average deviation' },
    { k: 'ndtR', sec: 'Foot alignment (NDT)', l: 'Right foot' },
    { k: 'ndtL', sec: 'Foot alignment (NDT)', l: 'Left foot' },
    { k: 'ffi', sec: 'Foot function (FFI)', l: 'FFI score' }];
  const INK = [23, 22, 28], MUT = [107, 104, 117], AMB = [245, 177, 26], LINE = [227, 223, 211], SOFT = [246, 244, 238];

  /* ---------- statistics ---------- */
  const ok = v => typeof v === 'number' && isFinite(v);
  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const f = (v, d = 2) => v == null || !isFinite(v) ? '–' : v.toFixed(d);
  const msd = a => a.length ? `${f(mean(a))} ± ${f(sd(a))}` : '–';
  const fp = p => p == null || !isFinite(p) ? '–' : p < 0.001 ? '<0.001*' : p.toFixed(3) + (p < 0.05 ? '*' : '');

  function pairedT(d) {
    const n = d.length, s = sd(d);
    if (n < 2 || !s) return null;
    const t = mean(d) / (s / Math.sqrt(n));
    return { t, df: n - 1, p: 2 * (1 - jStat.studentt.cdf(Math.abs(t), n - 1)), dz: mean(d) / s };
  }
  function anova(groups) {
    const gs = groups.filter(g => g.length > 0);
    const N = gs.reduce((s, g) => s + g.length, 0), k = gs.length;
    if (k < 2 || N - k < 1) return null;
    const all = gs.flat(), gm = mean(all);
    const ssb = gs.reduce((s, g) => s + g.length * (mean(g) - gm) ** 2, 0);
    const ssw = gs.reduce((s, g) => s + g.reduce((a, x) => a + (x - mean(g)) ** 2, 0), 0);
    if (ssw === 0) return null;
    const F = (ssb / (k - 1)) / (ssw / (N - k));
    return { F, df1: k - 1, df2: N - k, p: 1 - jStat.centralF.cdf(F, k - 1, N - k), eta: ssb / (ssb + ssw) };
  }
  function chiSq(tab) { // rows = categories, cols = groups
    const cols = tab[0].map((_, j) => j).filter(j => tab.reduce((s, r) => s + r[j], 0) > 0);
    const rows = tab.filter(r => cols.reduce((s, j) => s + r[j], 0) > 0);
    if (rows.length < 2 || cols.length < 2) return null;
    const N = rows.reduce((s, r) => s + cols.reduce((a, j) => a + r[j], 0), 0);
    let x2 = 0, small = false;
    rows.forEach(r => cols.forEach(j => {
      const e = cols.reduce((a, jj) => a + r[jj], 0) * rows.reduce((a, rr) => a + rr[j], 0) / N;
      if (e < 5) small = true;
      x2 += (r[j] - e) ** 2 / e;
    }));
    const df = (rows.length - 1) * (cols.length - 1);
    return { x2, df, p: 1 - jStat.chisquare.cdf(x2, df), small };
  }

  /* ---------- charts (drawn on canvas, placed as images) ---------- */
  function niceMax(v) { if (!(v > 0)) return 1; const e = Math.pow(10, Math.floor(Math.log10(v))); const m = v / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * e; }
  function barChart(series, labels, colors, opts) {
    // series: [{name, values:[...per label], sds:[...]}]
    const W = 1800, H = opts.h || 720, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    const L = 130, R = 40, T = 90, B = 110, pw = W - L - R, ph = H - T - B;
    const top = niceMax(Math.max(...series.flatMap(s => s.values.map((v, i) => (v || 0) + (s.sds?.[i] || 0)))) * 1.05);
    x.font = '600 30px Helvetica, Arial, sans-serif'; x.textAlign = 'right'; x.textBaseline = 'middle';
    for (let i = 0; i <= 5; i++) {
      const y = T + ph - ph * i / 5; x.strokeStyle = i ? '#ece9e0' : '#b9b5aa'; x.lineWidth = i ? 2 : 3;
      x.beginPath(); x.moveTo(L, y); x.lineTo(W - R, y); x.stroke();
      x.fillStyle = '#6b6875'; x.fillText(+(top * i / 5).toPrecision(3) + '', L - 18, y);
    }
    const gw = pw / labels.length, bw = Math.min(150, gw * 0.7 / series.length);
    labels.forEach((lab, gi) => {
      const cx = L + gw * gi + gw / 2, x0 = cx - bw * series.length / 2;
      series.forEach((s, si) => {
        const v = s.values[gi]; if (v == null) return;
        const bh = ph * v / top, bx = x0 + si * bw + 6, by = T + ph - bh;
        x.fillStyle = colors[si](gi); x.beginPath(); x.roundRect ? x.roundRect(bx, by, bw - 12, bh, [10, 10, 0, 0]) : x.rect(bx, by, bw - 12, bh); x.fill();
        const s1 = s.sds?.[gi]; if (s1) {
          const mx = bx + (bw - 12) / 2, y1 = T + ph - ph * (v + s1) / top, y2 = T + ph - ph * Math.max(0, v - s1) / top;
          x.strokeStyle = '#17161c'; x.lineWidth = 3; x.beginPath(); x.moveTo(mx, y1); x.lineTo(mx, y2); x.moveTo(mx - 14, y1); x.lineTo(mx + 14, y1); x.moveTo(mx - 14, y2); x.lineTo(mx + 14, y2); x.stroke();
        }
        x.fillStyle = '#17161c'; x.font = '700 26px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'bottom';
        x.fillText((+v.toFixed(2)) + '', bx + (bw - 12) / 2, (s1 ? T + ph - ph * (v + s1) / top : by) - 8);
      });
      x.fillStyle = '#17161c'; x.font = '700 32px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'top';
      x.fillText(lab, cx, T + ph + 22);
    });
    // legend
    x.textBaseline = 'middle'; x.textAlign = 'left'; x.font = '600 28px Helvetica, Arial, sans-serif';
    let lx = L; series.forEach((s, si) => { x.fillStyle = colors[si](0); x.fillRect(lx, 30, 34, 34); x.fillStyle = '#17161c'; x.fillText(s.name, lx + 46, 48); lx += x.measureText(s.name).width + 110; });
    if (opts.note) { x.fillStyle = '#6b6875'; x.textAlign = 'right'; x.font = '500 24px Helvetica, Arial, sans-serif'; x.fillText(opts.note, W - R, 48); }
    return cv.toDataURL('image/jpeg', 0.9);
  }
  const tint = (c, a) => `rgb(${c.map(v => Math.round(v + (255 - v) * a)).join(',')})`;

  /* ---------- PDF ---------- */
  window.DrNoraReport = function (cases, meta) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const PW = 210, M = 16, CW = PW - 2 * M;
    let y = 0;
    const groups = GROUPS.map(g => ({ ...g, rows: cases.filter(c => c.group === g.k) }));
    const vals = (rows, ph, k) => rows.map(c => c[ph] && c[ph][k]).filter(ok);
    const pairs = (rows, k) => rows.filter(c => ok(c.pre && c.pre[k]) && ok(c.post && c.post[k])).map(c => c.post[k] - c.pre[k]);
    const bmi = c => c.height > 0 && c.weight > 0 ? c.weight / (c.height / 100) ** 2 : null;

    const h1 = (t, sub) => {
      need(18);
      doc.setFillColor(...AMB); doc.roundedRect(M, y, 3, 9, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...INK); doc.text(t, M + 7, y + 7);
      y += 12;
      if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUT); const ls = doc.splitTextToSize(sub, CW); doc.text(ls, M, y); y += ls.length * 4.4 + 2; }
    };
    const need = h => { if (y + h > 297 - 18) { doc.addPage(); y = 18; } };
    const table = (head, body, opt) => {
      doc.autoTable(Object.assign({
        startY: y, head: [head], body, margin: { left: M, right: M }, theme: 'grid',
        styles: { font: 'helvetica', fontSize: 8.6, cellPadding: 2.2, lineColor: LINE, lineWidth: 0.2, textColor: INK, halign: 'center', valign: 'middle' },
        headStyles: { fillColor: [23, 22, 28], textColor: AMB, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: SOFT },
        columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } }
      }, opt || {}));
      y = doc.lastAutoTable.finalY + 6;
    };

    /* cover band */
    doc.setFillColor(12, 12, 15); doc.rect(0, 0, PW, 52, 'F');
    doc.setDrawColor(...AMB); doc.setLineWidth(2.2); doc.circle(M + 11, 24, 10, 'S');
    doc.setDrawColor(243, 241, 234); doc.setLineWidth(2.4); doc.lines([[3.4, -11.5, 13.6, -11.5, 17, 0]], M + 2.5, 29.5, [1, 1], 'S', false);
    doc.setFillColor(...AMB); doc.circle(M + 11, 15.5, 1.7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(26); doc.setTextColor(...AMB); doc.text('Dr.NORA', M + 27, 24);
    doc.setFontSize(12); doc.setTextColor(243, 241, 234); doc.text('Flexible flatfoot study · statistical report', M + 27, 31.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(170, 168, 178);
    doc.text(`Generated ${meta.date}  ·  by ${meta.by}  ·  ${cases.length} cases in the database`, M + 27, 38.5);
    y = 64;

    /* 1. overview */
    h1('1. Sample overview', 'Cases per group and how many have complete pre and post measurements (all 7 outcome values entered).');
    const full = (c, ph) => OUT.every(o => ok(c[ph] && c[ph][o.k]));
    const un = cases.filter(c => !GROUPS.some(g => g.k === c.group)).length;
    table(['Group', 'Intervention', 'Cases', 'Male', 'Female', 'Pre complete', 'Post complete'],
      groups.map(g => [g.n, g.t, g.rows.length, g.rows.filter(c => c.sex === 'Male').length, g.rows.filter(c => c.sex === 'Female').length, g.rows.filter(c => full(c, 'pre')).length, g.rows.filter(c => full(c, 'post')).length])
        .concat([['Total', '', cases.length - un, cases.filter(c => c.sex === 'Male' && c.group).length, cases.filter(c => c.sex === 'Female' && c.group).length, cases.filter(c => c.group && full(c, 'pre')).length, cases.filter(c => c.group && full(c, 'post')).length]]),
      { columnStyles: { 0: { halign: 'left', fontStyle: 'bold' }, 1: { halign: 'left' } }, didParseCell: d => { if (d.section === 'body' && d.row.index === 3) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [251, 239, 208]; } } });
    if (un) { doc.setFontSize(8.5); doc.setTextColor(...MUT); doc.text(`${un} case(s) have no group yet and are left out of every analysis below.`, M, y - 2); y += 4; }

    /* 2. baseline */
    h1('2. Baseline characteristics', 'Mean ± SD for each group. p-values compare the three groups: one-way ANOVA for continuous variables, chi-square test for sex. A non-significant p means the groups were comparable at baseline.');
    const dem = [['Age (years)', c => c.age], ['Height (cm)', c => c.height], ['Weight (kg)', c => c.weight], ['BMI (kg/m2)', bmi]];
    const body2 = dem.map(([l, fn]) => { const gs = groups.map(g => g.rows.map(fn).filter(ok)); const a = anova(gs); return [l, ...gs.map(msd), a ? fp(a.p) : '–']; });
    const sexTab = [groups.map(g => g.rows.filter(c => c.sex === 'Male').length), groups.map(g => g.rows.filter(c => c.sex === 'Female').length)];
    const cs = chiSq(sexTab);
    const pc = (n, d) => d ? `${n} (${Math.round(n / d * 100)}%)` : '–';
    body2.push(['Sex: male, n (%)', ...groups.map((g, i) => pc(sexTab[0][i], sexTab[0][i] + sexTab[1][i])), cs ? fp(cs.p) + (cs.small ? '†' : '') : '–']);
    body2.push(['Sex: female, n (%)', ...groups.map((g, i) => pc(sexTab[1][i], sexTab[0][i] + sexTab[1][i])), '']);
    table(['Variable', ...groups.map(g => `${g.n}\n(n = ${g.rows.length})`), 'p-value'], body2);
    if (cs && cs.small) { doc.setFontSize(8); doc.setTextColor(...MUT); doc.text('† Some expected counts are below 5, so the chi-square p-value is approximate (Fisher’s exact test is preferred).', M, y - 2); y += 4; }
    need(70);
    const img0 = barChart(
      [{ name: 'Age (years)', values: groups.map(g => mean(g.rows.map(c => c.age).filter(ok))), sds: groups.map(g => sd(g.rows.map(c => c.age).filter(ok))) },
       { name: 'BMI (kg/m2)', values: groups.map(g => mean(g.rows.map(bmi).filter(ok))), sds: groups.map(g => sd(g.rows.map(bmi).filter(ok))) }],
      groups.map(g => g.n), [() => '#9c9aa6', () => '#f5b11a'], { h: 620, note: 'mean ± SD' });
    doc.addImage(img0, 'JPEG', M, y, CW, CW * 620 / 1800); y += CW * 620 / 1800 + 8;

    /* 3. outcomes */
    need(150);
    h1('3. Outcome measures: pre vs post', 'For every outcome, lower values mean a better result (less deviation, less navicular drop, less foot disability). Change = post - pre, so a negative change is an improvement. Within-group p = paired t-test on cases with both pre and post values; d = Cohen’s dz effect size (|0.2| small, |0.5| medium, |0.8| large).');
    const summary = [];
    OUT.forEach((o, i) => {
      need(118);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...INK);
      doc.text(`3.${i + 1}  ${o.sec}${o.sec.indexOf(o.l) < 0 ? ' · ' + o.l : ''}`, M, y + 4); y += 8;
      const st = groups.map(g => {
        const pre = vals(g.rows, 'pre', o.k), post = vals(g.rows, 'post', o.k), d = pairs(g.rows, o.k), t = pairedT(d);
        const pm = mean(g.rows.filter(c => ok(c.pre && c.pre[o.k]) && ok(c.post && c.post[o.k])).map(c => c.pre[o.k]));
        return { g, pre, post, d, t, pct: pm ? mean(d) / pm * 100 : null };
      });
      const img = barChart(
        [{ name: 'Pre', values: st.map(s => mean(s.pre)), sds: st.map(s => sd(s.pre)) }, { name: 'Post', values: st.map(s => mean(s.post)), sds: st.map(s => sd(s.post)) }],
        groups.map(g => g.n), [gi => tint(GROUPS[gi].c, .62), gi => `rgb(${GROUPS[gi].c.join(',')})`], { h: 600, note: 'mean ± SD' });
      const ih = CW * 600 / 1800 * 0.86;
      doc.addImage(img, 'JPEG', M + CW * 0.07, y, CW * 0.86, ih); y += ih + 3;
      table(['Group', 'Pre\nmean ± SD', 'Post\nmean ± SD', 'Pairs', 'Change\nmean ± SD', '% change', 'p (paired t)', 'Cohen’s d'],
        st.map(s => [s.g.n, msd(s.pre), msd(s.post), s.d.length, msd(s.d), s.pct == null ? '–' : f(s.pct, 1) + '%', s.t ? fp(s.t.p) : '–', s.t ? f(s.t.dz) : '–']));
      const aPost = anova(st.map(s => s.post)), aChg = anova(st.map(s => s.d));
      summary.push([o.sec === o.l ? o.l : `${o.sec.replace(' (NDT)', '').replace(' (FFI)', '')} – ${o.l}`, ...st.map(s => s.t ? fp(s.t.p) : '–'), aPost ? fp(aPost.p) : '–', aChg ? fp(aChg.p) : '–', aChg ? f(aChg.eta) : '–']);
      doc.setFontSize(8.4); doc.setTextColor(...MUT);
      doc.text(`Between groups (one-way ANOVA): post values ${aPost ? `F(${aPost.df1}, ${aPost.df2}) = ${f(aPost.F)}, p = ${fp(aPost.p)}` : 'not enough data'};  change scores ${aChg ? `F(${aChg.df1}, ${aChg.df2}) = ${f(aChg.F)}, p = ${fp(aChg.p)}, eta sq. = ${f(aChg.eta)}` : 'not enough data'}.`, M, y - 2, { maxWidth: CW });
      y += 8;
    });

    /* 4. summary */
    doc.addPage(); y = 18;
    h1('4. Summary of significance', 'Within-group columns show the paired t-test p-value (pre vs post) for each group. Between-group columns compare the three groups. * p < 0.05.');
    table(['Outcome', 'Group A\np', 'Group B\np', 'Group C\np', 'Between\npost p', 'Between\nchange p', 'eta sq.\nchange'], summary,
      { columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 52 } }, didParseCell: d => { if (d.section === 'body' && String(d.cell.raw).indexOf('*') > 0) { d.cell.styles.textColor = [176, 77, 51]; d.cell.styles.fontStyle = 'bold'; } } });

    h1('5. Methods and notes');
    const notes = [
      'Descriptive statistics are mean ± standard deviation (SD, n - 1).',
      'Within-group change (pre vs post) uses the paired t-test, only on cases that have both values. Effect size is Cohen’s dz = mean change / SD of change.',
      'Between-group comparisons use one-way ANOVA (F test) on post values and on change scores; eta sq. is the share of variance explained by group. Sex distribution uses the chi-square test of independence.',
      'These tests assume roughly normal data. With small groups, check normality (e.g. Shapiro-Wilk) and consider non-parametric tests (Wilcoxon, Kruskal–Wallis) or a mixed ANOVA / ANCOVA in SPSS for the final thesis analysis. Pairwise post-hoc tests are not included here.',
      'p-values are two-sided; * marks p < 0.05. Results reflect the data at the time of export and are exploratory until data collection ends.',
      'Patient names are left out of this report on purpose; cases are referred to by number only.'];
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...INK);
    notes.forEach(n => { const ls = doc.splitTextToSize(n, CW - 6); need(ls.length * 4.6 + 2); doc.setFillColor(...AMB); doc.circle(M + 1.2, y - 1.2, 0.9, 'F'); doc.text(ls, M + 5, y); y += ls.length * 4.6 + 2.2; });

    /* footer on every page */
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUT);
      doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, 285, PW - M, 285);
      doc.text('Dr.NORA · Flexible flatfoot study', M, 290); doc.text(`Page ${i} of ${pages}`, PW - M, 290, { align: 'right' });
    }
    return doc.output('blob');
  };
})();
