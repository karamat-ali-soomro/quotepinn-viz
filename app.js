const $ = id => document.getElementById(id);
const MODELS = { pinn_staged: ['PINN (staged)', '#2457c5'], pinn_noncausal: ['PINN (no stages)', '#8b5cf6'], fdm: ['FDM', '#e08a00'] };
const NAMES = { base: 'Base quotes', trade: 'Trade event', lagged: 'Lagged quotes' };
let S, B, K, T, regime = 'base';

async function load(name) {
    const res = await fetch('data/' + name);
    if (!res.ok) throw new Error(name + ' not found');
    return res.json();
}

function plot(id, traces, layout = {}) {
    Plotly.react(id, traces, {
        margin: { l: 55, r: 10, t: 10, b: 45 },
        font: { family: 'Arial, sans-serif', size: 12 },
        legend: { orientation: 'h', y: 1.15 },
        ...layout
    }, { responsive: true, displaylogo: false });
}
const axes = (x, y, extra = {}) => ({ xaxis: { title: x }, yaxis: { title: y, ...extra } });
const line = (name, x, y, color, extra = {}) => ({ name, x, y, mode: 'lines', line: { color, ...extra } });

function surface(id, z, title, marker, colors = 'Viridis') {
    plot(id, [
        { type: 'surface', x: K, y: T, z, colorscale: colors, showscale: false },
        { type: 'scatter3d', mode: 'lines', ...marker, line: { color: '#e0245e', width: 7 }, showlegend: false }
    ], {
        margin: { l: 0, r: 0, t: 0, b: 0 },
        uirevision: 'keep', // keep camera angle on slider updates
        scene: { xaxis: { title: 'Strike' }, yaxis: { title: 'Time' }, zaxis: { title }, camera: { eye: { x: 1.5, y: -1.6, z: 0.8 } } }
    });
}

function drawData() {
    const r = S.regimes[regime],
        j = +$('k').value,
        m = $('metric').value;
    const side = m.startsWith('put') ? 'put' : 'call',
        isSpread = m.endsWith('S');
    const d = r[side],
        z = isSpread ? d.spread : d.mid;
    const title = isSpread ? 'Spread' : 'Price';
    const col = a => a.map(row => row[j]);
    $('kv').textContent = K[j];
    surface('data3d', z, title, { x: T.map(() => K[j]), y: T, z: col(z) });
    plot('dataSlice', isSpread ? [line('Spread', T, col(d.spread), '#2457c5')] : [line('Ask', T, col(d.ask), '#c2410c'), line('Mid', T, col(d.mid), '#172033'), line('Bid', T, col(d.bid), '#15803d')],
        axes('Time (years)', `${title} at strike ${K[j]}`));
}

function drawVol() {
    const i = +$('t').value,
        id = $('model').value,
        err = $('view').value === 'err';
    const z = B.surfaces[id][regime][err ? 'sigma_err' : 'sigma_pred'];
    $('tv').textContent = T[i].toFixed(2) + ' years';
    surface('vol3d', z, err ? 'Error' : 'Volatility', { x: K, y: K.map(() => T[i]), z: z[i] }, err ? 'RdBu' : 'Viridis');
    plot('smile', [
        line('True', K, S.meta.sigma_true[i], '#172033', { dash: 'dash' }),
        ...Object.entries(MODELS).map(([m, [n, c]]) => line(n, K, B.surfaces[m][regime].sigma_pred[i], c))
    ], axes('Strike', 'Volatility'));
    const q = S.regimes[regime].call,
        gap = a => a[i].map((v, j) => v - q.mid[i][j]);
    plot('fit', [
        {...line('Bid', K, gap(q.bid), '#94a3b8'), showlegend: false },
        {...line('Bid to ask range', K, gap(q.ask), '#94a3b8'), fill: 'tonexty', fillcolor: 'rgba(148,163,184,.25)' },
        ...Object.entries(MODELS).map(([m, [n, c]]) => line(n, K, gap(B.surfaces[m][regime].call_pred), c))
    ], axes('Strike', 'Call price minus mid'));
}

function drawResults() {
    const rows = B.metrics_table.filter(r => r.regime === regime);
    const cols = [
        ['Volatility error', 'vol_rmse', v => v.toFixed(5), v => v],
        ['Delta error', 'delta_rmse_eff', v => v.toFixed(5), v => v],
        ['Calls inside bid-ask', 'inside_call_pct', v => v.toFixed(1) + '%', v => -v],
        ['Estimated spot', 'S_hat', v => v.toFixed(3), v => Math.abs(v - S.regimes[regime].S_eff)],
        ['Update time', 'tier1_ms', v => v.toFixed(0) + ' ms', v => v]
    ];
    $('table').innerHTML = '<tr><th>Method</th>' + cols.map(c => `<th>${c[0]}</th>`).join('') + '</tr>' +
        rows.map(r => `<tr><td>${MODELS[r.model][0]}</td>` + cols.map(([, key, fmt, score]) => {
            const best = score(r[key]) === Math.min(...rows.map(o => score(o[key])));
            return `<td class="${best ? 'best' : ''}">${fmt(r[key])}</td>`;
        }).join('') + '</tr>').join('');
    plot('speed', [{
        type: 'bar',
        x: rows.map(r => MODELS[r.model][0]),
        y: rows.map(r => r.tier1_ms),
        marker: { color: rows.map(r => MODELS[r.model][1]) }
    }], axes('', 'Milliseconds'));
}

// shared across regimes
function drawFixed() {
    const h = B.experiments.hedging_pnl;
    const series = [
        ['stale_spot', 'Stale spot', '#dc2626'], ...Object.entries(MODELS).map(([k, v]) => [k, ...v])
    ];
    const make = (sweep, x, key) => series.map(([k, n, c]) => line(n, sweep.map(p => p[x]), sweep.map(p => p.strategies[k] ? p.strategies[k][key] : null), c));
    plot('loss', make(h.spot_shock_sweep, 'dS', 'pickoff_loss_book_100'), {...axes('Stock price move ($)', 'Loss ($, log scale)', { type: 'log' }), legend: { orientation: 'h', y: -0.3 } });
    plot('lag', make(h.lag_sweep, 'lag', 'delta_rmse'), {...axes('Quote lag', 'Delta error', { rangemode: 'tozero' }), legend: { orientation: 'h', y: -0.3 } });
}

function setRegime(id) {
    regime = id;
    const r = S.regimes[id];
    document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id));
    const trades = r.trades.map(t => `${t.side} at strike ${t.K}, time ${t.T.toFixed(2)}`).join('; ');
    $('info').textContent = `True stock price: ${r.S_true}. Quoted stock price: ${r.S_eff}.` + (trades ? ` Trades: ${trades}.` : '');
    drawData();
    drawVol();
    drawResults();
}

async function start() {
    try {
        [S, B] = await Promise.all([load('scenarios.json'), load('benchmarks.json')]);
        ({ K, T } = S.meta);
        $('k').max = K.length - 1;
        $('t').max = T.length - 1;
        $('model').innerHTML = Object.entries(MODELS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('');
        for (const [id, name] of Object.entries(NAMES)) {
            const b = document.createElement('button');
            b.textContent = name;
            b.dataset.id = id;
            b.onclick = () => setRegime(id);
            $('regimes').append(b);
        }
        $('k').oninput = $('metric').onchange = drawData;
        $('t').oninput = $('model').onchange = $('view').onchange = drawVol;
        setRegime(regime);
        drawFixed();
    } catch (e) {
        $('info').textContent = `Failed to load data: ${e.message}`;
    }
}
start();