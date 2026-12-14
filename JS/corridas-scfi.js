/**
 * corridas-scfi.js — Captura de corridas metrológicas por lado (NOM-005-SCFI-2017).
 * 3 gastos (máximo, medio, mínimo) × 3 corridas: Lc, t¼ (s), T(°C) y lectura del dispensario (mL).
 *
 * Cálculo según PT-01 y la hoja de validación de Dirección (fórmulas excel.xlsx, dic-2026). El SUDI anterior sumaba
 * Lc·(10·Kc) fuera del Cts, distinto a la fórmula que imprime el propio dictamen: se corrigió a (V20 + Lc·Kc)·Cts.
 *   Cts   = 1 + α(Tmv − 20), α = 0.0000477, Tmv = T(°C) capturada en CADA corrida (temperatura de trabajo de la
 *           medida volumétrica, NOM-005-SCFI-2017 7.2.5.2 y PT-01). Comprobado contra el historial del SUDI anterior.
 *   Vcmv  = (V20 + Lc·Kc)·Cts             (mL)   Lc en divisiones; Kc = mL por división del certificado
 *   E     = I − Vcmv                       (mL)   I = lectura del dispensario
 *   Dif   = I − volumen nominal (20000)    (mL)
 *   T     = t¼ · 4 / 60                    (min)  t¼ = segundos cronometrados en ¼ de la prueba (PT-01)
 *   qv    = Vcmv / 1000 / T                (L/min)
 *   E.Rep = Emax − Emin de cada gasto (se calcula solo; se compara contra la repetibilidad tolerada)
 *   Se reporta el mayor E.Rep de los tres gastos y el E de mayor valor absoluto.
 * Guarda en sudi_scfi_instrumentos.pruebas (rpc sudi_scfi_guardar_pruebas, SQL 0021).
 * Lo consume JS/formatos-scfi.js (bloqueMetrologico) para las hojas de corridas del Dictamen,
 * que además recalcula con estas mismas fórmulas al generar el dictamen.
 * Uso: SUDICorridas.abrir({ DB, inspeccion, lado, soloLectura, onGuardado })
 */
(() => {
    'use strict';
    const ALFA = 0.0000477;
    const TMV = null;               // ya no hay temperatura fija: se usa la T(°C) de cada corrida
    const GASTOS = [['max', 'Gasto máximo'], ['med', 'Gasto medio'], ['min', 'Gasto mínimo']];
    const SOLO_PC = { temp: true, lect: true };   // en celular se ocultan: la temperatura va arriba y la lectura es 20000 por default
    const ULTIMA_TEMP = {};                         // última temperatura usada por verificación (se propone en los demás lados)
    // MODO PRÁCTICA (capacitación). Genera lecturas de ejemplo como lo hacía el SUDI anterior: Lc entero dentro del rango
    // de LC, temperatura dentro del rango (subiendo corrida a corrida) y tiempos típicos por gasto. El lado queda marcado
    // con practica: true para siempre: el dictamen sale con marca "CAPACITACIÓN – SIN VALIDEZ" y la verificación no se puede cerrar.
    const T_PRACTICA = { max: [0.27, 0.33], med: [0.53, 0.67], min: [0.93, 1.07] };
    function generarPractica(insp) {
        const rnd = (a, b) => a + Math.random() * (b - a);
        const lcA = num(insp.lc_min) ?? -1, lcB = num(insp.lc_max) ?? 1;
        const tA = num(insp.temp_min) ?? 20, tB = num(insp.temp_max) ?? 23;
        const out = {}; let temp = Math.round(rnd(tA, Math.max(tA, tB - 1)));
        GASTOS.forEach(([k]) => {
            out[k] = { lc: [], t4: [], temp: [], lect: [20000, 20000, 20000] };
            for (let n = 0; n < 3; n++) {
                out[k].lc.push(Math.round(rnd(lcA, lcB)));
                out[k].t4.push(Number((rnd(...T_PRACTICA[k]) * 15).toFixed(1)));   // t¼ en segundos
                if (Math.random() < 0.35 && temp < tB) temp++;
                out[k].temp.push(temp);
            }
        });
        return out;
    }
    const CAMPOS = [['lc', 'Lc (div)'], ['t4', 't¼ (s)'], ['temp', 'T (°C)'], ['lect', 'Dispensario (mL)']];
    // Corridas guardadas antes con T en minutos: se muestran como t¼ en segundos (T·60/4)
    const aT4 = (g) => (g.t4 && g.t4.length ? g.t4 : (g.t || []).map((x) => (num(x) === null ? null : Number((num(x) * 15).toFixed(2)))));
    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const num = (x) => (x === '' || x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Number(x));
    const r = (x, d) => (x === null ? null : Number(x.toFixed(d)));
    const f = (x, d = 2) => (x === null || x === undefined ? '—' : Number(x).toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d }));

    // Equipo patrón: el elegido en General; si no hay, el del verificador que realizó; si no, el del que firma.
    async function patron(DB, insp) {
        const { data, error } = await DB.sb.from('sudi_scfi_equipos').select('*').eq('activo', true);
        if (error) throw new Error(DB.mensajeError ? DB.mensajeError(error) : error.message);
        const eq = (insp.equipo_id && (data || []).find((e) => e.id === insp.equipo_id)) || (data || []).find((e) => e.verificador_id === insp.realizo_id) || (data || []).find((e) => e.verificador_id === insp.inspector_id) || null;
        const vol = eq?.instrumentos?.volumetrico || null;
        if (!vol) return null;
        let v20 = num(vol.valor_certificado) ?? num(vol.nominal_ml);
        if (v20 !== null && v20 < 1000) v20 *= 1000;          // capturado en litros → mL
        // Kc del certificado = mL por división de la escala; entra tal cual en (V20 + Lc·Kc)·Cts (PT-01, hoja de validación)
        const kc = num(vol.kc) ?? 1;
        const mlDiv = kc;
        let nominal = num(vol.nominal_ml) ?? 20000;
        if (nominal < 1000) nominal *= 1000;
        // Límites: los del equipo; si no están capturados, los de la NOM con Vn = nominal (L)
        const vn = nominal / 1000;
        const emtEq = num(insp.tipo === 'inicial' ? (num(vol.emt_inicial) ?? vol.emt) : vol.emt);
        const emt = emtEq ?? (insp.tipo === 'inicial' ? 10 + 2 * vn : 20 + 4 * vn);
        const repetibilidad = num(vol.repetibilidad) ?? 20 + 2 * vn;
        return { nombre: eq.nombre || '', serie: vol.id_interna || vol.serie || '', v20, kc, mlDiv, nominal, emt: r(emt, 2), repetibilidad: r(repetibilidad, 2) };
    }

    function calcular(entrada, pat) {
        const out = { version: 2 };
        const todosE = [], rs = [];
        const nominal = pat?.nominal ?? 20000;
        GASTOS.forEach(([k]) => {
            const g = entrada[k] || {};
            const vcmv = [], e = [], qv = [], disp = [], tmin = [];
            for (let n = 0; n < 3; n++) {
                const lc = num(g.lc?.[n]), tq = num(aT4(g)[n]), I = num(g.lect?.[n]), T = num(g.temp?.[n]);
                const t = tq !== null ? tq * 4 / 60 : null;              // minutos de la prueba completa
                tmin.push(t === null ? null : r(t, 4));
                const cts = T !== null ? 1 + ALFA * (T - 20) : null;   // sin temperatura no se puede corregir el volumen
                let V = null;
                if (pat?.v20 !== null && pat?.v20 !== undefined && lc !== null && cts !== null) V = (pat.v20 + lc * pat.mlDiv) * cts;
                const E = V !== null && I !== null ? I - V : null;
                vcmv.push(r(V, 2)); e.push(r(E, 2)); qv.push(V !== null && t ? r(V / 1000 / t, 2) : null);
                disp.push(I, I !== null ? r(I - nominal, 2) : null);
                if (E !== null) todosE.push(r(E, 2));
            }
            const ev = e.filter((x) => x !== null);
            const R = ev.length >= 2 ? r(Math.max(...ev) - Math.min(...ev), 2) : null;
            if (R !== null) rs.push(R);
            out[k] = { lc: (g.lc || []).map(num), t4: aT4(g).map(num), t: tmin, temp: (g.temp || []).map(num), lect: (g.lect || []).map(num), disp, vcmv, e, qv, r: R, rep: [R] };
        });
        out.e_max = todosE.length ? todosE.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)) : null;
        out.rep_resultado = rs.length ? Math.max(...rs) : null;
        out.emt = pat?.emt ?? null;
        out.repetibilidad = pat?.repetibilidad ?? null;
        out.cumple_emt = out.e_max !== null && out.emt !== null ? Math.abs(out.e_max) <= out.emt : null;
        out.cumple_rep = out.rep_resultado !== null && out.repetibilidad !== null ? out.rep_resultado <= out.repetibilidad : null;
        out.patron = pat ? { serie: pat.serie, v20_ml: pat.v20, kc: pat.kc, ml_div: pat.mlDiv, nominal_ml: nominal, alfa: ALFA, tmv: 'corrida' } : null;
        return out;
    }

    const IN = 'w-full px-2 py-1 text-xs text-right bg-dark-900 border border-dark-700 rounded text-white focus:outline-none focus:border-brand-yellow disabled:opacity-70';
    const veredicto = (ok) => (ok === null ? '<span class="text-gray-500">—</span>' : ok ? '<span class="text-emerald-400 font-semibold">Cumple</span>' : '<span class="text-red-400 font-semibold">No cumple</span>');

    async function abrir({ DB, inspeccion, lado, soloLectura = false, onGuardado }) {
        if (!lado?.id) { App.toast('Primero da "Guardar lados"; después captura las corridas.', 'warning'); return; }
        let pat = null, avisoPat = '';
        try { pat = await patron(DB, inspeccion); } catch (err) { avisoPat = err.message; }
        if (!pat) avisoPat ||= 'No hay equipo patrón con Medida Volumétrica: elígelo en la pestaña General → "Equipo patrón" y guarda. Mientras, se puede capturar pero no calcular Vcmv ni errores.';
        else if (pat.v20 === null) avisoPat = 'La medida volumétrica no tiene "Valor certificado" ni "Nominal (mL)" en SCFI → Equipos: no se puede calcular Vcmv.';
        const p0 = lado.pruebas || {};
        const ent = {};
        // Valor por default en una captura nueva: lectura del dispensario 20000 mL (editable)
        const nueva = !lado.pruebas;
        GASTOS.forEach(([k]) => { const g = p0[k] || {}; ent[k] = { lc: g.lc || [], t4: aT4(g), temp: g.temp || [], lect: g.lect || (nueva ? [20000, 20000, 20000] : []) }; });
        // Rangos esperados capturados por el inspector en General (solo validan, no generan lecturas)
        const rng = { lc: [num(inspeccion.lc_min), num(inspeccion.lc_max)], temp: [num(inspeccion.temp_min), num(inspeccion.temp_max)] };
        const hayRango = rng.lc.some((x) => x !== null) || rng.temp.some((x) => x !== null);
        // Temperatura inicial: la que ya tenga este lado (si es una sola), o la última usada en esta verificación
        const tempsLado = GASTOS.flatMap(([k]) => ent[k].temp).map(num).filter((x) => x !== null);
        const tempIni = tempsLado.length && tempsLado.every((x) => x === tempsLado[0]) ? tempsLado[0]
            : !tempsLado.length ? (ULTIMA_TEMP[inspeccion.id] ?? num(inspeccion.visual?.temp_prueba) ?? (num(inspeccion.temp_min) !== null && num(inspeccion.temp_min) === num(inspeccion.temp_max) ? num(inspeccion.temp_min) : null)) : null;
        if (tempIni !== null && !tempsLado.length) GASTOS.forEach(([k]) => { ent[k].temp = [tempIni, tempIni, tempIni]; });
        const txtR = (rr, u) => `${rr[0] ?? '—'} a ${rr[1] ?? '—'}${u}`;
        const dis = soloLectura ? 'disabled' : '';

        const wrap = document.createElement('div');
        wrap.className = 'fixed inset-0 z-[100000] bg-black/70 backdrop-blur-sm flex items-start justify-center p-3 overflow-y-auto';
        wrap.innerHTML = `
            <div class="bg-dark-800 border border-dark-700 rounded-2xl w-full max-w-5xl my-4">
                <div class="flex items-center justify-between px-5 py-4 border-b border-dark-700">
                    <div><p class="text-white font-bold">Corridas · Lado ${esc(lado.lado)} · ${esc(lado.combustible || '')}</p>
                        <p class="text-[11px] text-gray-400">Disp. ${esc(lado.dispensario || '—')} · ${esc(lado.marca || '')} ${esc(lado.modelo || '')} · Serie ${esc(lado.serie || '—')}${pat ? ` · Equipo ${esc(pat.nombre)} · MV ${esc(pat.serie)} · V20 ${f(pat.v20, 1)} mL · Kc ${f(pat.kc, 3)} (${f(pat.mlDiv, 2)} mL/div)` : ''}</p></div>
                    <button type="button" data-c-cerrar class="text-gray-400 hover:text-white text-xl"><i class="ph ph-x"></i></button>
                </div>
                <div class="p-5 space-y-4">
                    ${avisoPat ? `<p class="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">${esc(avisoPat)}</p>` : ''}
                    ${hayRango ? `<p class="text-[11px] text-gray-400">Rango esperado · LC: <b class="text-white">${txtR(rng.lc, ' div')}</b> · Temperatura: <b class="text-white">${txtR(rng.temp, ' °C')}</b></p>` : ''}
                    ${soloLectura ? '' : `<div class="flex flex-wrap items-end gap-3 bg-dark-900 border border-dark-700 rounded-xl px-4 py-3">
                        <div><label class="block text-[11px] text-gray-400 mb-1">Temperatura de la prueba (°C)${num(inspeccion.visual?.temp_prueba) !== null ? ' · de General' : ''}</label>
                            <input id="c-temp" type="number" step="any" inputmode="decimal" value="${esc(tempIni ?? '')}" class="w-32 px-2 py-2.5 md:py-1.5 text-base md:text-sm text-right bg-dark-800 border border-dark-600 rounded text-white focus:outline-none focus:border-brand-yellow"></div>
                        <p class="text-[11px] text-gray-400 flex-1 min-w-[200px]">Se copia a las 9 corridas de este lado. Si alguna corrida tuvo otra temperatura, corrígela en su renglón (en computadora). Solo captura Lc y t¼ (segundos de ¼ de la prueba) de cada corrida: lo demás se calcula.</p>
                    </div>`}
                    <div id="c-practica-aviso" class="${lado.pruebas?.practica ? '' : 'hidden'} text-sm font-bold text-red-300 bg-red-600/20 border-2 border-red-500 rounded-xl px-4 py-3">MODO PRÁCTICA (CAPACITACIÓN): estas lecturas son de ejemplo, no medidas. El dictamen sale con la marca "CAPACITACIÓN – SIN VALIDEZ" y esta verificación no se puede cerrar.</div>
                    <p id="c-fuera" class="hidden text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2"></p>
                    <div id="c-resumen" class="grid grid-cols-2 md:grid-cols-4 gap-2"></div>
                    ${GASTOS.map(([k, nom]) => `
                    <div class="border border-dark-700 rounded-xl overflow-x-auto">
                        <table class="w-full md:min-w-[780px] text-sm md:text-xs">
                            <thead class="bg-dark-900 text-gray-400"><tr><th class="px-2 py-2 text-left">${nom}</th>${CAMPOS.map(([c, h]) => `<th class="px-1 py-2 font-semibold ${SOLO_PC[c] ? 'hidden md:table-cell' : ''}">${h}</th>`).join('')}<th class="hidden md:table-cell px-2 text-brand-yellow">Dif (mL)</th><th class="hidden md:table-cell px-2 text-brand-yellow">Vcmv (mL)</th><th class="px-2 text-brand-yellow">E (mL)</th><th class="hidden md:table-cell px-2 text-brand-yellow">qv (L/min)</th></tr></thead>
                            <tbody>${[0, 1, 2].map((n) => `<tr class="border-t border-dark-700"><td class="px-2 text-gray-400 whitespace-nowrap">Corrida ${n + 1}</td>
                                ${CAMPOS.map(([c]) => `<td class="px-1 py-1 ${SOLO_PC[c] ? 'hidden md:table-cell' : ''}"><input ${dis} type="number" step="any" inputmode="decimal" enterkeyhint="next" data-g="${k}" data-c="${c}" data-n="${n}" value="${esc(ent[k][c][n] ?? '')}" class="${IN} py-2.5 md:py-1.5 text-base md:text-xs"></td>`).join('')}
                                <td class="hidden md:table-cell px-2 text-right text-gray-300" data-o="${k}-dif-${n}"></td><td class="hidden md:table-cell px-2 text-right text-white" data-o="${k}-vcmv-${n}"></td><td class="px-2 text-right text-white" data-o="${k}-e-${n}"></td><td class="hidden md:table-cell px-2 text-right text-white" data-o="${k}-qv-${n}"></td></tr>`).join('')}
                                <tr class="border-t border-dark-700"><td colspan="9" class="px-2 py-1.5 text-right text-gray-400">E.Rep (repetibilidad) = Emax − Emin: <b class="text-white" data-o="${k}-r"></b> mL</td></tr>
                            </tbody>
                        </table>
                    </div>`).join('')}
                    <p class="text-[11px] text-gray-500">PT-01: Vcmv = (V20 + Lc·Kc)·Cts, Cts = 1 + α(T − 20) con la T (°C) de cada corrida, α = ${ALFA}. E = lectura del dispensario − Vcmv. Dif = lectura − 20000. T = t¼ × 4. qv = Vcmv / T. E.Rep se calcula solo por gasto. Se reporta el mayor E.Rep de los tres gastos y el E de mayor valor absoluto.</p>
                </div>
                <div class="flex justify-end gap-2 px-5 py-4 border-t border-dark-700">
                    <button type="button" data-c-cerrar class="px-4 py-2 text-sm rounded-lg font-semibold bg-dark-900 border border-dark-700 text-gray-300 hover:text-white">${soloLectura ? 'Cerrar' : 'Cancelar'}</button>
                    ${soloLectura ? '' : '<button type="button" id="c-practica" class="mr-auto px-4 py-2 text-sm rounded-lg font-semibold bg-red-600/20 border border-red-500/60 text-red-300 hover:bg-red-600/30 inline-flex items-center gap-2" title="Solo para capacitación: llena lecturas de ejemplo"><i class="ph ph-graduation-cap"></i> Generar datos P</button>'}
                    ${soloLectura ? '' : '<button type="button" id="c-guardar" class="px-4 py-2 text-sm rounded-lg font-semibold bg-brand-yellow text-dark-900 hover:bg-yellow-400 inline-flex items-center gap-2"><i class="ph ph-floppy-disk"></i> Guardar corridas</button>'}
                </div>
            </div>`;
        document.body.appendChild(wrap);
        const o = (id) => wrap.querySelector(`[data-o="${id}"]`);
        let res = null;
        // Historial migrado del SUDI anterior: se muestran sus valores originales hasta que alguien edite una celda
        let editado = false;
        const historico = lado.pruebas?.origen === 'sudi_anterior';
        let practica = Boolean(lado.pruebas?.practica);

        function leer() {
            wrap.querySelectorAll('[data-g]').forEach((el) => { ent[el.dataset.g][el.dataset.c][Number(el.dataset.n)] = el.value; });
        }
        function marcarRango() {
            let fuera = 0;
            wrap.querySelectorAll('[data-c="lc"], [data-c="temp"]').forEach((el) => {
                const [a, b] = rng[el.dataset.c]; const x = num(el.value);
                const mal = x !== null && ((a !== null && x < a) || (b !== null && x > b));
                el.classList.toggle('border-red-500', mal); el.classList.toggle('text-red-400', mal);
                if (mal) fuera++;
            });
            const p = wrap.querySelector('#c-fuera');
            p.classList.toggle('hidden', !fuera);
            p.textContent = fuera ? `${fuera} lectura(s) fuera del rango esperado de LC o temperatura. Verifica que esté bien capturada.` : '';
            return fuera;
        }
        function refrescar() {
            leer();
            marcarRango();
            res = historico && !editado ? lado.pruebas : calcular(ent, pat);
            GASTOS.forEach(([k]) => {
                for (let n = 0; n < 3; n++) {
                    o(`${k}-dif-${n}`).textContent = f(res[k].disp[n * 2 + 1], 0);
                    o(`${k}-vcmv-${n}`).textContent = f(res[k].vcmv[n]);
                    const e = res[k].e[n], el = o(`${k}-e-${n}`);
                    el.textContent = f(e);
                    el.className = `px-2 text-right ${e !== null && res.emt !== null && Math.abs(e) > res.emt ? 'text-red-400 font-semibold' : 'text-white'}`;
                    o(`${k}-qv-${n}`).textContent = f(res[k].qv[n], 2);
                }
                const rEl = o(`${k}-r`);
                rEl.textContent = f(res[k].r);
                rEl.className = res[k].r !== null && res.repetibilidad !== null && res[k].r > res.repetibilidad ? 'text-red-400' : 'text-white';
            });
            const caja = (t, v, extra) => `<div class="bg-dark-900 border border-dark-700 rounded-lg px-3 py-2"><p class="text-[11px] text-gray-500">${t}</p><p class="text-sm text-white font-bold">${v}</p>${extra ? `<p class="text-[11px]">${extra}</p>` : ''}</div>`;
            wrap.querySelector('#c-resumen').innerHTML = caja('Error máximo (mL)', f(res.e_max), veredicto(res.cumple_emt))
                + caja('EMT ± (mL)', f(res.emt), '')
                + caja('E.Rep mayor (mL)', f(res.rep_resultado), veredicto(res.cumple_rep))
                + caja('Repetibilidad tolerada (mL)', f(res.repetibilidad), '');
        }
        refrescar();
        wrap.addEventListener('input', (e) => {
            if (e.target.id === 'c-temp') {
                wrap.querySelectorAll('[data-c="temp"]').forEach((el) => { el.value = e.target.value; });
                editado = true; refrescar(); return;
            }
            if (e.target.matches('[data-g]')) { editado = true; refrescar(); }
        });
        // Enter pasa al siguiente campo visible (Lc → T(min) → siguiente corrida)
        wrap.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || !e.target.matches('[data-g], #c-temp')) return;
            e.preventDefault();
            const vis = [...wrap.querySelectorAll('#c-temp, [data-g]')].filter((el) => el.offsetParent !== null && !el.disabled);
            vis[vis.indexOf(e.target) + 1]?.focus();
        });
        const regenerar = () => {
            const g = generarPractica(inspeccion);
            wrap.querySelectorAll('[data-g]').forEach((el) => { el.value = g[el.dataset.g][el.dataset.c][Number(el.dataset.n)]; });
            const tg = wrap.querySelector('#c-temp'); if (tg) tg.value = '';
            practica = true; editado = true;
            wrap.querySelector('#c-practica-aviso').classList.remove('hidden');
            refrescar();
        };
        wrap.querySelector('#c-practica')?.addEventListener('click', regenerar);
        // Como el SUDI anterior: en modo práctica cada vez que se abre salen lecturas nuevas (solo capacitación)
        if (practica && !historico && !soloLectura) regenerar();
        const cerrar = () => wrap.remove();
        wrap.querySelectorAll('[data-c-cerrar]').forEach((b) => b.addEventListener('click', cerrar));

        wrap.querySelector('#c-guardar')?.addEventListener('click', async (ev) => {
            const btn = ev.currentTarget;
            refrescar();
            btn.disabled = true;
            try {
                const datos = { ...res, actualizado: new Date().toISOString(), ...(practica ? { practica: true } : {}) };
                await DB.rpc('sudi_scfi_guardar_pruebas', { p_instrumento: String(lado.id), p_pruebas: datos });
                lado.pruebas = datos;
                const tg = num(wrap.querySelector('#c-temp')?.value);
                if (tg !== null) ULTIMA_TEMP[inspeccion.id] = tg;
                const malo = res.cumple_emt === false || res.cumple_rep === false;
                App.toast(malo ? 'Corridas guardadas. Ojo: el lado NO cumple; revisa si debe quedar como "Rechaza".' : 'Corridas guardadas.', malo ? 'warning' : 'success');
                cerrar();
                onGuardado?.(datos);
            } catch (err) {
                const m = err.original?.code === 'PGRST202' || /sudi_scfi_guardar_pruebas|does not exist|schema cache/i.test(err.message) ? 'Falta correr el SQL 0021 en Supabase (falla de instalación, no del usuario).' : err.message;
                App.toast(m, 'error');
                btn.disabled = false;
            }
        });
    }

    window.SUDICorridas = { abrir, calcular, patron, generarPractica, ALFA, TMV };
})();
