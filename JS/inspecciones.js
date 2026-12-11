/**
 * inspecciones.js — SCFI → Inspecciones (SCFI/inspecciones.html) conectada a Supabase.
 * Puntos 12, 17, 18, 19 y 20 (supabase/0006_sudi_inspecciones_scfi.sql):
 *   · Folio automático DI-CAL-AA-ZZ-N / AF-N (rpc sudi_scfi_crear_inspeccion).
 *   · Bitácora (horas, tiempo según norma, BIEN/MAL, quién firma y quién hizo el trabajo).
 *   · Lados con flexograma, distintivo y precinto (rpc sudi_scfi_guardar_lados).
 *   · Evidencias (fotos/videos) y documentos (dictamen, orden de servicio).
 * Usa: JS/app.js (App.*), JS/supabase-client.js (DB.*), JS/hologramas.js (formato de folios).
 */
(() => {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toast = (m, tipo = 'success') => App.toast(m, tipo);
    const fmtNum = (n) => Number(n || 0).toLocaleString('es-MX');
    const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const fmtFechaLarga = (v) => { if (!v) return '—'; const [a, m, d] = String(v).slice(0, 10).split('-'); return `${Number(d)} de ${MESES[Number(m) - 1]} del ${a}`; };
    const hoy = () => new Date().toISOString().slice(0, 10);
    const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
    const fmtMoney = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const IVA = 0.16;
    // Minutos entre inicio (fecha+hora) y término (fecha+hora). Si no hay fecha de término se toma la de inicio.
    function minutosEntre(fi, hi, ff, hf) {
        if (!fi || !hi || !hf) return null;
        const a = new Date(`${String(fi).slice(0, 10)}T${hhmm(hi)}:00`);
        const b = new Date(`${String(ff || fi).slice(0, 10)}T${hhmm(hf)}:00`);
        const m = Math.round((b - a) / 60000);
        return Number.isFinite(m) ? m : null;
    }
    const fmtDuracion = (m) => (m == null ? '—' : m < 0 ? 'Término antes del inicio' : `${Math.floor(m / 60)} h ${m % 60} min`);
    const fmtFolio = (tipo, f) => (window.SUDIHolo ? SUDIHolo.fmtFolio(tipo, f) : String(f ?? ''));
    const leerFolio = (t) => { const d = String(t ?? '').replace(/\D/g, ''); return d ? Number(d) : null; };
    // Fecha/hora local actuales (para la hora de término automática)
    const p2 = (n) => String(n).padStart(2, '0');
    const ahoraHHMM = () => { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
    // Hora final automática = hora real en que el inspector termina (marca verificación final o cierra), solo si aún no tiene
    function horaFinAuto() {
        if (actual.hora_fin) return {};
        const c = { fecha_termino: actual.fecha_termino || hoyISO(), hora_fin: ahoraHHMM() };
        const m = minutosEntre(actual.fecha_inspeccion, hhmm(actual.hora_inicio), c.fecha_termino, c.hora_fin);
        if (m != null && m >= 0) c.tiempo_total_min = m;
        return c;
    }
    const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };

    const TIPOS = {
        periodica_1: 'Periódica 1er periodo', periodica_2: 'Periódica 2do periodo',
        extraordinaria_1: 'Extraordinaria 1er periodo', extraordinaria_2: 'Extraordinaria 2do periodo', inicial: 'Inicial',
    };
    const ESTATUS = {
        programada: { label: 'Programada', clase: 'bg-blue-500/15 border-blue-500/30 text-blue-400', icono: 'ph-calendar' },
        en_proceso: { label: 'En proceso', clase: 'bg-amber-500/15 border-amber-500/30 text-amber-400', icono: 'ph-timer' },
        terminada:  { label: 'Terminada',  clase: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400', icono: 'ph-check-circle' },
        cancelada:  { label: 'Cancelada',  clase: 'bg-red-500/15 border-red-500/30 text-red-400', icono: 'ph-x-circle' },
    };
    const ETAPAS = [
        ['etapa_visual', 'Verificación visual', 'ph-eye'],
        ['etapa_metrologica', 'Verificación metrológica', 'ph-gas-pump'],
        ['etapa_final', 'Verificación final', 'ph-check'],
        ['etapa_informacion_final', 'Información final', 'ph-list-bullets'],
    ];

    const IN = 'w-full px-3 py-2 text-sm bg-dark-900 border border-dark-700 rounded-lg text-white focus:outline-none focus:border-brand-yellow transition-colors disabled:opacity-60 [color-scheme:dark]';
    const LB = 'block text-xs text-gray-400 mb-1';
    const BTN = 'px-4 py-2 text-sm rounded-lg font-semibold transition-colors inline-flex items-center gap-2 disabled:opacity-50';
    const BTN2 = `${BTN} bg-dark-800 border border-dark-700 text-gray-300 hover:bg-dark-700 hover:text-white`;
    const BTNY = `${BTN} bg-brand-yellow text-dark-900 hover:bg-yellow-400`;

    const POR_PAGINA = 12;
    let DB = null;
    let pagina = 1, total = 0, filas = [];
    let filtros = { estatus: '', inspector: '', desde: '', hasta: '', texto: '' };
    let inspectores = [];
    let verificadores = [];         // con firma autorizada (sudi_usuarios.firma_verificador)
    let equipos = [];               // equipos patrón activos (sudi_scfi_equipos)
    let actual = null;              // inspección abierta (fila de la vista)
    let lados = [];                 // lados en edición
    let ladosSinGuardar = false;    // hay cambios en Lados que aún no se guardan (el dictamen no los ve)
    let foliosInsp = { flexograma: [], inicial: [], distintivo: [], precinto: [] };

    // ---------------------------------------------------------------
    // Estructura de la página y modales
    // ---------------------------------------------------------------
    function montar() {
        $('insp-app').innerHTML = `
            <div class="flex flex-wrap items-end gap-3 mb-6">
                <div id="insp-chips" class="flex flex-wrap gap-2"></div>
                <div class="flex flex-wrap gap-2 ml-auto">
                    <select id="f-inspector" class="${IN} w-56"><option value="">Todos los inspectores</option></select>
                    <input type="date" id="f-desde" class="${IN} w-40" title="Desde">
                    <input type="date" id="f-hasta" class="${IN} w-40" title="Hasta">
                </div>
            </div>
            <div id="insp-grid" class="grid grid-cols-1 xl:grid-cols-2 gap-6"></div>
            <div class="flex items-center justify-between mt-8 text-sm text-gray-400">
                <span id="insp-mostrando"></span>
                <div class="flex items-center gap-2">
                    <button type="button" id="insp-prev" class="${BTN2}"><i class="ph ph-caret-left"></i></button>
                    <span id="insp-pagina"></span>
                    <button type="button" id="insp-next" class="${BTN2}"><i class="ph ph-caret-right"></i></button>
                </div>
            </div>`;

        modal('modal-insp-nueva', 'Nueva verificación', 'ph-plus-circle', `
            <form id="nv-form" class="space-y-4">
                <div class="bg-brand-yellow/10 border border-brand-yellow/40 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                    <span class="text-sm text-gray-300">Folio que se asignará</span>
                    <span id="nv-folio" class="font-mono font-bold text-xl text-brand-yellow">—</span>
                </div>
                <div class="relative">
                    <label class="${LB}">Cliente o permiso (PL) *</label>
                    <input id="nv-cliente-buscar" autocomplete="off" class="${IN}" placeholder="Busca por PL, número de estación, razón social o RFC">
                    <div id="nv-cliente-res" class="absolute z-10 left-0 right-0 mt-1 bg-dark-900 border border-dark-700 rounded-lg max-h-56 overflow-y-auto hidden"></div>
                    <p id="nv-cliente-sel" class="text-xs text-brand-yellow mt-1"></p>
                </div>
                <div><label class="${LB}">Estación *</label><select id="nv-estacion" class="${IN}"><option value="">Primero elige el cliente</option></select></div>
                <div class="grid grid-cols-2 gap-3">
                    <div><label class="${LB}">Verificador SUDI (firma) *</label><select id="nv-inspector" class="${IN}"></select></div>
                    <div><label class="${LB}">¿Quién realiza el trabajo?</label><select id="nv-realizo" class="${IN}"></select></div>
                    <div><label class="${LB}">Tipo de inspección *</label><select id="nv-tipo" class="${IN}"><option value="">Selecciona...</option>${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
                    <div><label class="${LB}">Fecha de inspección *</label><input id="nv-fecha" type="date" class="${IN}"></div>
                    <div><label class="${LB}">Zona del folio *</label><select id="nv-zona" class="${IN}"></select></div>
                    <div class="flex items-end"><label class="flex items-center gap-2 text-sm text-gray-300 pb-2"><input id="nv-af" type="checkbox" class="accent-yellow-500 w-4 h-4"> Alto flujo (folio AF)</label></div>
                    <div id="nv-lib-wrap" class="col-span-2 hidden"><label class="${LB}">Usar un folio liberado (de una verificación eliminada)</label><select id="nv-liberado" class="${IN}"></select></div>
                </div>
                <div><label class="${LB}">Observaciones</label><textarea id="nv-obs" rows="2" class="${IN}"></textarea></div>
                <p class="text-[11px] text-gray-500">Mangueras, precio por manguera y viáticos se capturan después, en la pestaña General de la verificación.</p>
                <div class="flex justify-end gap-3">
                    <button type="button" data-modal-close="" class="${BTN} text-gray-300 hover:bg-dark-700">Cancelar</button>
                    <button type="submit" id="nv-guardar" class="${BTNY}"><i class="ph ph-floppy-disk"></i> Crear verificación</button>
                </div>
            </form>`, 'max-w-2xl');

        modal('modal-insp-detalle', 'Verificación', 'ph-clipboard-text', `
            <div class="flex border-b border-dark-700 mb-5 overflow-x-auto text-sm" id="det-tabs">
                ${[['general', 'General'], ['lados', 'Lados y hologramas'], ['bitacora', 'Bitácora'], ['evidencias', 'Evidencias'], ['documentos', 'Documentos'], ['comentarios', 'Comentarios']]
                    .map(([k, l], i) => `<button type="button" data-tab="${k}" class="px-4 py-2.5 border-b-2 whitespace-nowrap font-semibold ${i ? 'border-transparent text-gray-400' : 'border-brand-yellow text-white'}">${l}</button>`).join('')}
            </div>
            <div id="det-etapas" class="flex flex-wrap gap-2 mb-5"></div>
            <div data-panel="general"></div>
            <div data-panel="lados" class="hidden"></div>
            <div data-panel="bitacora" class="hidden"></div>
            <div data-panel="evidencias" class="hidden"></div>
            <div data-panel="documentos" class="hidden"></div>
            <div data-panel="comentarios" class="hidden"></div>`, 'max-w-6xl');

        modal('modal-insp-consecutivo', 'Consecutivos de folios', 'ph-hash', `
            <p class="text-xs text-gray-400 mb-4">Escribe el <b>último</b> consecutivo usado en el SUDI anterior para que los folios nuevos continúen después de él. No se puede bajar si ya hay folios mayores.</p>
            <form id="cons-form" class="space-y-3">
                <div class="grid grid-cols-2 gap-3">
                    <div><label class="${LB}">Serie</label><select id="cons-serie" class="${IN}"></select></div>
                    <div><label class="${LB}">Último consecutivo</label><input id="cons-ultimo" type="number" min="0" class="${IN}"></div>
                </div>
                <p id="cons-actual" class="text-xs text-brand-yellow"></p>
                <div class="flex justify-end gap-3">
                    <button type="button" data-modal-close="" class="${BTN} text-gray-300 hover:bg-dark-700">Cerrar</button>
                    <button type="submit" class="${BTNY}"><i class="ph ph-floppy-disk"></i> Guardar</button>
                </div>
            </form>`);
    }

    function modal(id, titulo, icono, cuerpo, ancho = 'max-w-md') {
        const div = document.createElement('div');
        div.innerHTML = `
        <div id="${id}" data-modal="" class="hidden fixed inset-0 z-50 flex items-center justify-center px-4">
            <div class="modal-backdrop absolute inset-0 bg-black/60 backdrop-blur-sm"></div>
            <div class="modal-panel relative bg-dark-800 border border-dark-700 rounded-2xl shadow-2xl w-full ${ancho} p-6 max-h-[92vh] overflow-y-auto">
                <div class="flex items-center justify-between mb-4 gap-4">
                    <h3 class="text-white font-bold text-lg flex items-center gap-2 min-w-0"><i class="ph ${icono} text-brand-yellow"></i> <span data-titulo class="truncate">${titulo}</span></h3>
                    <button type="button" data-modal-close="" class="text-gray-500 hover:text-white transition-colors"><i class="ph ph-x text-xl"></i></button>
                </div>
                ${cuerpo}
            </div>
        </div>`;
        document.body.appendChild(div.firstElementChild);
    }

    const opcionesUsuarios = (vacio) => `<option value="">${vacio}</option>` + inspectores.map((u) => `<option value="${u.id}">${esc(u.nombre_completo)}</option>`).join('');
    const yo = () => DB?.perfil?.id;
    const puedeCapturar = (i) => DB.puedeEditar() || [i?.inspector_id, i?.realizo_id].includes(yo());

    // ---------------------------------------------------------------
    // Listado
    // ---------------------------------------------------------------
    function consulta(q) {
        if (filtros.estatus) q = q.eq('estatus', filtros.estatus);
        // P-03: los folios no se borran; las canceladas solo se ven en su filtro (o buscando el folio)
        else if (!filtros.texto.trim()) q = q.neq('estatus', 'cancelada');
        if (filtros.inspector) q = q.or(`inspector_id.eq.${filtros.inspector},realizo_id.eq.${filtros.inspector}`);
        if (filtros.desde) q = q.gte('fecha_inspeccion', filtros.desde);
        if (filtros.hasta) q = q.lte('fecha_inspeccion', filtros.hasta);
        const t = filtros.texto.trim().replace(/[,()%*\\]/g, ' ').trim();
        if (t) q = q.or(['folio', 'razon_social', 'cliente_comercial', 'estacion_nombre', 'permiso', 'numero_estacion', 'inspector']
            .map((c) => `${c}.ilike.%${t}%`).join(','));
        return q;
    }

    async function pintarChips() {
        const conteos = await Promise.all(['', ...Object.keys(ESTATUS)].map(async (k) => {
            let q = DB.sb.from('sudi_v_scfi_insp_lista').select('id', { count: 'exact', head: true });
            const f = { ...filtros, estatus: k };
            const prev = filtros; filtros = f; q = consulta(q); filtros = prev;
            const { count } = await q;
            return [k, count || 0];
        }));
        $('insp-chips').innerHTML = conteos.map(([k, n]) => `
            <button type="button" data-estatus="${k}" class="px-3 py-1.5 rounded-lg border text-xs font-semibold ${filtros.estatus === k ? 'ring-2 ring-brand-yellow ' : ''}${k ? ESTATUS[k].clase : 'bg-dark-800 text-gray-300 border-dark-700'}">
                ${k ? ESTATUS[k].label : 'Todas'} <span class="opacity-80">(${fmtNum(n)})</span></button>`).join('');
    }

    function tarjeta(i, idx) {
        const st = ESTATUS[i.estatus] || ESTATUS.programada;
        const etapas = ETAPAS.map(([k, l]) => `<span title="${l}" class="w-2 h-2 rounded-full ${i[k] ? 'bg-emerald-400' : 'bg-dark-600'}"></span>`).join('');
        return `
        <button type="button" data-idx="${idx}" class="text-left bg-dark-800 rounded-xl border border-dark-700 flex flex-col sm:flex-row hover:-translate-y-1 hover:border-brand-yellow/50 transition-all relative group">
            <div class="flex-1 p-6 pl-8 relative min-w-0">
                <div class="absolute left-0 top-0 bottom-0 w-1 ${i.alto_flujo ? 'bg-purple-500' : 'bg-dark-600'} group-hover:bg-brand-yellow transition-colors rounded-l-xl"></div>
                <h3 class="text-lg font-bold text-white mb-2 group-hover:text-brand-yellow transition-colors">Folio: ${esc(i.folio)}</h3>
                <p class="text-[13px] text-gray-300 font-medium mb-1 uppercase tracking-wide truncate">${esc(i.razon_social || i.cliente_comercial || 'Cliente sin nombre')}</p>
                <p class="text-xs text-gray-500 mb-0.5 truncate">Estación: ${esc(i.numero_estacion || i.estacion_nombre || '—')}</p>
                <p class="text-xs text-gray-500 mb-4 truncate">PL: ${esc(i.permiso || '—')}</p>
                <div class="flex flex-wrap items-center gap-2">
                    <span class="text-[11px] font-bold text-blue-400 uppercase tracking-widest inline-flex items-center gap-1 bg-blue-500/10 px-2 py-1 rounded"><i class="ph ph-user text-sm"></i> ${esc(i.inspector || 'Sin inspector')}</span>
                    ${i.realizo && i.realizo !== i.inspector ? `<span class="text-[11px] text-gray-400 inline-flex items-center gap-1"><i class="ph ph-wrench"></i> ${esc(i.realizo)}</span>` : ''}
                    <span class="flex items-center gap-1 ml-1">${etapas}</span>
                </div>
            </div>
            <div class="w-full sm:w-[250px] bg-dark-900/50 p-6 flex flex-col justify-between border-t sm:border-t-0 sm:border-l border-dark-700 rounded-b-xl sm:rounded-bl-none sm:rounded-r-xl">
                <div class="space-y-3 mb-5">
                    <div><p class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Fecha inspección:</p><p class="text-sm text-blue-300 font-medium">${fmtFechaLarga(i.fecha_inspeccion)}</p></div>
                    <div><p class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Tipo de inspección:</p><p class="text-sm text-gray-300 font-medium">${TIPOS[i.tipo] || i.tipo}</p></div>
                    <div><p class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Facturación:</p><p class="text-sm text-gray-300 font-medium">${i.facturacion === 'facturado' ? `Facturado ${esc(i.factura || '')}` : 'No facturado'}</p></div>
                </div>
                <div class="w-full ${st.clase} border text-center py-2 rounded-lg font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2"><i class="ph ${st.icono} text-lg"></i> ${st.label}</div>
            </div>
        </button>`;
    }

    async function cargar() {
        const grid = $('insp-grid');
        grid.innerHTML = '<div class="col-span-full py-16 text-center text-gray-500 text-sm"><i class="ph ph-spinner animate-spin"></i> Cargando verificaciones...</div>';
        try {
            const desde = (pagina - 1) * POR_PAGINA;
            const { data, error, count } = await consulta(DB.sb.from('sudi_v_scfi_insp_lista').select('*', { count: 'exact' }))
                .order('fecha_inspeccion', { ascending: false, nullsFirst: false }).order('consecutivo', { ascending: false, nullsFirst: false })
                .range(desde, desde + POR_PAGINA - 1);
            if (error) throw new Error(DB.mensajeError(error));
            filas = data; total = count || 0;
            const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
            grid.innerHTML = filas.length ? filas.map(tarjeta).join('')
                : '<div class="col-span-full py-16 text-center text-gray-500 text-sm bg-dark-800 border border-dashed border-dark-700 rounded-xl">No se encontraron verificaciones con ese criterio.</div>';
            $('insp-mostrando').textContent = total ? `Mostrando ${desde + 1} a ${desde + filas.length} de ${fmtNum(total)} verificaciones` : '';
            $('insp-pagina').textContent = `Pág. ${pagina} de ${paginas}`;
            $('insp-prev').disabled = pagina <= 1;
            $('insp-next').disabled = pagina >= paginas;
            pintarChips().catch(() => {});
        } catch (err) {
            grid.innerHTML = `<div class="col-span-full py-10 text-center text-red-400 text-sm">${esc(err.message)}</div>`;
        }
    }

    // ---------------------------------------------------------------
    // Nueva verificación (folio automático)
    // ---------------------------------------------------------------
    let nvCliente = null;
    let nvEstaciones = [];

    async function previewFolio() {
        const fecha = $('nv-fecha').value || hoy();
        const yy = fecha.slice(2, 4);
        const af = $('nv-af').checked;
        const serie = `${af ? 'AF' : 'DI-CAL'}-${yy}`;
        // Folios liberados de esta serie (verificaciones eliminadas)
        const libs = await DB.listar('sudi_folios_liberados', { filtros: { serie }, orden: 'consecutivo' }).catch(() => []);
        const antes = $('nv-liberado').value;
        $('nv-liberado').innerHTML = '<option value="">No, usar el siguiente folio</option>' + libs.map((l) => `<option value="${esc(l.folio)}">${esc(l.folio)}</option>`).join('');
        $('nv-liberado').value = libs.some((l) => l.folio === antes) ? antes : '';
        $('nv-lib-wrap').classList.toggle('hidden', !libs.length);
        if ($('nv-liberado').value) { $('nv-folio').textContent = $('nv-liberado').value; return; }
        try {
            const ult = await DB.rpc('sudi_scfi_ultimo_consecutivo', { p_serie: serie });
            const n = (ult || 0) + 1;
            $('nv-folio').textContent = af ? `AF-${n}` : `DI-CAL-${yy}-${$('nv-zona').value || '03'}-${n}`;
            if (!ult && DB.esAdmin()) $('nv-folio').textContent += '  ⚠ ajusta el consecutivo';
        } catch (_) { $('nv-folio').textContent = '—'; }
    }

    async function abrirNueva() {
        nvCliente = null; nvEstaciones = [];
        $('nv-form').reset();
        $('nv-cliente-sel').textContent = '';
        $('nv-estacion').innerHTML = '<option value="">Primero elige el cliente</option>';
        $('nv-inspector').innerHTML = '<option value="">Selecciona...</option>' + verificadores.map((u) => `<option value="${u.id}">${esc(u.nombre_completo)}</option>`).join('');
        $('nv-realizo').innerHTML = opcionesUsuarios('El mismo verificador');
        $('nv-fecha').value = hoy();
        const zonas = await DB.listar('sudi_zonas', { filtros: { activo: true }, orden: 'clave' }).catch(() => []);
        const zz = zonas.filter((z) => /^\d{2}$/.test(z.clave));
        $('nv-zona').innerHTML = (zz.length ? zz : [{ clave: '03', nombre: 'Chihuahua' }, { clave: '01', nombre: 'Juárez' }])
            .map((z) => `<option value="${z.clave}">${z.clave} · ${esc(z.nombre || '')}</option>`).join('');
        $('nv-zona').value = '03';
        previewFolio();
        App.openModal('modal-insp-nueva');
    }

    let tCli = null;
    // Busca clientes (razón social, nombre, RFC) y estaciones (PL, número de estación)
    async function buscarCliente() {
        const t = $('nv-cliente-buscar').value.trim().replace(/[,()%*\\]/g, ' ').trim();
        const box = $('nv-cliente-res');
        if (t.length < 2) { box.classList.add('hidden'); return; }
        const like = `%${t}%`;
        const [cli, est] = await Promise.all([
            DB.sb.from('clientes_catalogo').select('id, razon_social, nombre_comercial, rfc')
                .or(['razon_social', 'nombre_comercial', 'rfc'].map((c) => `${c}.ilike.${like}`).join(',')).limit(10),
            DB.sb.from('estaciones_servicio').select('id, cliente_id, nombre, nombre_comercial, permiso, numero_estacion, municipio')
                .or(['permiso', 'numero_estacion'].map((c) => `${c}.ilike.${like}`).join(',')).not('cliente_id', 'is', null).limit(10),
        ]);
        if (cli.error || est.error) { box.innerHTML = `<p class="p-3 text-xs text-red-400">${esc(DB.mensajeError(cli.error || est.error))}</p>`; box.classList.remove('hidden'); return; }
        // Nombre del cliente de cada estación encontrada
        const ids = [...new Set(est.data.map((e) => e.cliente_id))];
        let duenos = [];
        if (ids.length) {
            const r = await DB.sb.from('clientes_catalogo').select('id, razon_social, nombre_comercial, rfc').in('id', ids);
            duenos = r.data || [];
        }
        box._cli = cli.data; box._est = est.data; box._duenos = duenos;
        const itemsEst = est.data.map((e) => {
            const c = duenos.find((x) => String(x.id) === String(e.cliente_id));
            return `<button type="button" data-est="${esc(e.id)}" class="block w-full text-left px-3 py-2 text-sm hover:bg-dark-700">
                <span class="text-brand-yellow font-mono">${esc(e.permiso || e.numero_estacion)}</span>
                <span class="text-white"> · ${esc(c?.razon_social || c?.nombre_comercial || 'Cliente')}</span>
                <span class="text-xs text-gray-500"> ${esc(e.nombre_comercial || e.nombre || '')} ${e.municipio ? '· ' + esc(e.municipio) : ''}</span></button>`;
        });
        const itemsCli = cli.data.map((c) => `<button type="button" data-cli="${c.id}" class="block w-full text-left px-3 py-2 text-sm hover:bg-dark-700"><span class="text-white">${esc(c.razon_social || c.nombre_comercial)}</span> <span class="text-xs text-gray-500">${esc(c.rfc || '')}</span></button>`);
        box.innerHTML = itemsEst.length || itemsCli.length
            ? (itemsEst.length ? `<p class="px-3 pt-2 text-[10px] uppercase text-gray-500">Estaciones (PL)</p>${itemsEst.join('')}` : '')
              + (itemsCli.length ? `<p class="px-3 pt-2 text-[10px] uppercase text-gray-500">Clientes</p>${itemsCli.join('')}` : '')
            : '<p class="p-3 text-xs text-gray-500">No está en el catálogo. Dalo de alta en Clientes.</p>';
        box.classList.remove('hidden');
    }

    async function elegirCliente(c, estacionId = '') {
        nvCliente = c;
        $('nv-cliente-res').classList.add('hidden');
        $('nv-cliente-buscar').value = c.razon_social || c.nombre_comercial;
        $('nv-cliente-sel').textContent = c.rfc ? `RFC ${c.rfc}` : '';
        const { data } = await DB.sb.from('estaciones_servicio').select('id, nombre, nombre_comercial, permiso, numero_estacion, numero_mangueras, numero_dispensarios, municipio')
            .eq('cliente_id', String(c.id)).order('nombre');
        nvEstaciones = data || [];
        $('nv-estacion').innerHTML = nvEstaciones.length
            ? '<option value="">Selecciona la estación...</option>' + nvEstaciones.map((e) => `<option value="${esc(e.id)}">${esc(e.permiso || 'Sin PL')} · ${esc(e.nombre_comercial || e.nombre || '')} ${e.municipio ? '· ' + esc(e.municipio) : ''}</option>`).join('')
            : '<option value="">Este cliente no tiene estaciones (agrégalas en Clientes)</option>';
        if (estacionId) $('nv-estacion').value = estacionId;
    }

    async function crearVerificacion(ev) {
        ev.preventDefault();
        const falta = [];
        if (!nvCliente) falta.push('cliente');
        if (!$('nv-estacion').value) falta.push('estación');
        if (!$('nv-inspector').value) falta.push('verificador');
        if (!$('nv-tipo').value) falta.push('tipo');
        if (!$('nv-fecha').value) falta.push('fecha');
        if (falta.length) { toast(`Falta: ${falta.join(', ')}.`, 'error'); return; }
        const btn = $('nv-guardar');
        btn.disabled = true;
        try {
            const est = nvEstaciones.find((e) => e.id === $('nv-estacion').value);
            const nueva = await DB.rpc('sudi_scfi_crear_inspeccion', { p: {
                cliente_id: nvCliente.id, estacion_id: $('nv-estacion').value,
                inspector_id: $('nv-inspector').value, realizo_id: $('nv-realizo').value || $('nv-inspector').value,
                tipo: $('nv-tipo').value, fecha_inspeccion: $('nv-fecha').value, zona: $('nv-zona').value,
                alto_flujo: $('nv-af').checked, dispensarios: est?.numero_dispensarios ?? null,
                observaciones: $('nv-obs').value.trim() || null,
                folio_liberado: $('nv-liberado').value || null,
            } });
            App.closeModal('modal-insp-nueva');
            toast(`Verificación creada con folio ${nueva.folio}.`);
            pagina = 1;
            await cargar();
            abrirDetalle(nueva.id);
        } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
    }

    // ---------------------------------------------------------------
    // Detalle
    // ---------------------------------------------------------------
    function tab(nombre) {
        document.querySelectorAll('#det-tabs [data-tab]').forEach((b) => {
            const on = b.dataset.tab === nombre;
            b.classList.toggle('border-brand-yellow', on); b.classList.toggle('text-white', on);
            b.classList.toggle('border-transparent', !on); b.classList.toggle('text-gray-400', !on);
        });
        document.querySelectorAll('#modal-insp-detalle [data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== nombre));
        if (nombre === 'lados') pintarLados();
        if (nombre === 'evidencias') pintarEvidencias();
        if (nombre === 'comentarios') pintarComentarios();
    }

    // Columnas del SQL 0018 que la vista sudi_v_scfi_insp_lista no trae: se leen de la tabla y se combinan.
    let avisoSql0018 = false;
    // Columnas del SQL 0022 (datos de campo del inspector y del visitado)
    const COLS_0022 = 'inmovilizacion, fecha_orden_servicio, verificar_instrumentos, lc_min, lc_max, temp_min, temp_max, visitado, visual';
    let avisoSql0022 = false;
    async function conExtras(data) {
        let { data: x, error } = await DB.sb.from('sudi_scfi_inspecciones').select(`fecha_termino, tiempo_total_min, equipo_id, ${COLS_0022}`).eq('id', data.id).single();
        if (error && /inmovilizacion|fecha_orden_servicio|verificar_instrumentos|lc_m|temp_m|visitado|visual/.test(error.message || '')) {
            if (!avisoSql0022 && DB.esAdmin()) { avisoSql0022 = true; toast('Falta correr el SQL 0022 (inmovilización, rangos LC/temperatura y visitado).', 'warning'); }
            ({ data: x, error } = await DB.sb.from('sudi_scfi_inspecciones').select('fecha_termino, tiempo_total_min, equipo_id').eq('id', data.id).single());
        }
        if (error) {
            if (!avisoSql0018 && DB.esAdmin()) { avisoSql0018 = true; toast('Falta correr el SQL 0018 (fecha de término y tiempo total).', 'warning'); }
            return data;
        }
        return { ...data, ...x };
    }

    async function recargarActual() {
        const { data: d0, error } = await DB.sb.from('sudi_v_scfi_insp_lista').select('*').eq('id', actual.id).single();
        if (error) throw new Error(DB.mensajeError(error));
        const data = await conExtras(d0);
        actual = data;
        const i = filas.findIndex((f) => f.id === data.id);
        if (i >= 0) { filas[i] = data; const el = document.querySelector(`#insp-grid [data-idx="${i}"]`); if (el) el.outerHTML = tarjeta(data, i); }
    }

    async function abrirDetalle(id) {
        try {
            const { data: d0, error } = await DB.sb.from('sudi_v_scfi_insp_lista').select('*').eq('id', id).single();
            if (error) throw new Error(DB.mensajeError(error));
            const data = await conExtras(d0);
            actual = data;
            lados = null;
            document.querySelector('#modal-insp-detalle [data-titulo]').textContent = `${data.folio} · ${data.razon_social || ''}`;
            pintarEtapas(); pintarGeneral(); pintarBitacora(); pintarDocumentos();
            tab('general');
            App.openModal('modal-insp-detalle');
        } catch (err) { toast(err.message, 'error'); }
    }

    function pintarEtapas() {
        const i = actual;
        const puede = puedeCapturar(i) && !i.cerrada && i.estatus !== 'cancelada';
        $('det-etapas').innerHTML = ETAPAS.map(([k, l, ic]) => `
            <button type="button" data-etapa="${k}" ${puede ? '' : 'disabled'} class="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${i[k] ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400' : 'bg-dark-900 border-dark-700 text-gray-400 hover:text-white'}">
                <i class="ph ${i[k] ? 'ph-check-circle' : ic}"></i> ${l}</button>`).join('')
            + (i.cerrada
                ? `<span class="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/15 text-emerald-400 inline-flex items-center gap-1"><i class="ph ph-lock-key"></i> Cerrada ${i.cerrada_en ? new Date(i.cerrada_en).toLocaleDateString('es-MX') : ''}</span>
                   ${DB.puedeEditar() ? '<button type="button" id="det-reabrir" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-400 hover:bg-amber-500/10">Reabrir</button>' : ''}`
                : (puede ? '<button type="button" id="det-cerrar" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-yellow text-dark-900 inline-flex items-center gap-1"><i class="ph ph-lock-key"></i> Cerrar verificación</button>' : ''))
;
    }

    async function actualizar(cambios, msg) {
        try {
            await DB.actualizar('sudi_scfi_inspecciones', actual.id, cambios);
            await recargarActual();
            pintarEtapas(); pintarGeneral(); pintarBitacora(); pintarDocumentos();
            if (msg) toast(msg);
            return true;
        } catch (err) {
            const falta = /inmovilizacion|fecha_orden_servicio|verificar_instrumentos|lc_m|temp_m|visitado/.test(err.message || '');
            toast(falta ? 'Falta correr el SQL 0022 en Supabase (falla de instalación, no del usuario).' : err.message, 'error');
            return false;
        }
    }

    // ---- General ----
    function pintarGeneral() {
        const i = actual;
        const admin = DB.puedeEditar() ? '' : 'disabled';          // editable aun con la verificación cerrada
        const ed = DB.puedeEditar() && !i.cerrada ? '' : 'disabled'; // se bloquea al cerrar
        const caja = (k, v) => `<div class="bg-dark-900 border border-dark-700 rounded-lg px-4 py-2.5"><p class="text-[11px] text-gray-500">${k}</p><p class="text-sm text-white">${v}</p></div>`;
        const instrumentos = Number(i.mangueras_calc ?? i.mangueras ?? 0) || 0;
        const total = instrumentos * Number(i.precio_por_manguera || 0) + Number(i.viaticos || 0);
        document.querySelector('[data-panel="general"]').innerHTML = `
            <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
                ${caja('Folio', `<span class="font-mono font-bold">${esc(i.folio)}</span>${i.alto_flujo ? ' <span class="text-purple-400 text-xs">ALTO FLUJO</span>' : ''}`)}
                ${caja('Cliente', esc(i.razon_social || '—'))}
                ${caja('Estación', `${esc(i.permiso || '—')}<br><span class="text-xs text-gray-400">${esc(i.estacion_nombre || '')} ${i.estacion_municipio ? '· ' + esc(i.estacion_municipio) : ''}</span>`)}
                ${caja('Total c/IVA', `<span class="font-bold">$${fmtMoney(total)}</span><br><span class="text-[11px] text-gray-400">${fmtNum(instrumentos)} instr. × $${fmtMoney(i.precio_por_manguera)} + viáticos $${fmtMoney(i.viaticos)}<br>Subtotal $${fmtMoney(total / (1 + IVA))} · IVA $${fmtMoney(total - total / (1 + IVA))}</span>`)}
            </div>
            <form id="gen-form" class="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><label class="${LB}">Verificador SUDI</label><select id="g-inspector" ${ed} class="${IN}">${opcionesUsuarios('—')}</select></div>
                <div><label class="${LB}">¿Quién realizó el trabajo?</label><select id="g-realizo" ${ed} class="${IN}">${opcionesUsuarios('—')}</select></div>
                <div><label class="${LB}">Tipo</label><select id="g-tipo" ${ed} class="${IN}">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
                <div><label class="${LB}">Equipo patrón</label><select id="g-equipo" ${ed} class="${IN}">${opcionesEquipos()}</select><p id="g-equipo-info" class="text-[11px] mt-1"></p></div>
                <div><label class="${LB}">Instrumentos (mangueras)</label><div class="px-3 py-2 text-sm bg-dark-900/50 border border-dark-700 rounded-lg text-white" title="Se toma de los lados capturados (las mangueras que eligen los inspectores)">${fmtNum(instrumentos)} <span class="text-[11px] text-gray-500">${Number(i.lados_capturados) ? 'según lados capturados' : 'de la estación (aún sin lados)'}</span></div></div>

                <div id="g-resumen" class="col-span-2 md:col-span-3 bg-dark-900/50 border border-dark-700 rounded-lg px-3 py-2 text-xs text-gray-400"><i class="ph ph-spinner animate-spin"></i> Leyendo lados y hologramas...</div>
                <div class="col-span-2 md:col-span-4 mt-1 flex items-center gap-2 text-[11px] font-semibold text-emerald-400"><i class="ph ph-hard-hat"></i> DATOS DE CAMPO (INSPECTOR)</div>
                <div><label class="${LB}">Inmovilización</label><select id="g-inmov" ${ed} class="${IN}"><option value="no">No</option><option value="si">Sí</option></select></div>
                <div><label class="${LB}">Fecha de orden de servicio</label><input id="g-forden" type="date" ${ed} class="${IN}"></div>
                <div><label class="${LB}">Verificar instrumentos</label><select id="g-verificar" ${ed} class="${IN}"><option value="todos">Todos</option><option value="seleccionados">Solo los seleccionados</option></select></div>
                <div><label class="${LB}">Temperatura de la prueba (°C)</label><input id="g-tprueba" type="number" step="any" inputmode="decimal" ${ed} class="${IN}" placeholder="La medida en la jarra" title="Temperatura medida en campo: se propone en las corridas de todos los lados (se puede corregir por corrida)"></div>
                <div><label class="${LB}">LC mínimo (div)</label><select id="g-lcmin" ${ed} class="${IN}">${opcRango(-5, 5, 1)}</select></div>
                <div><label class="${LB}">LC máximo (div)</label><select id="g-lcmax" ${ed} class="${IN}">${opcRango(-5, 5, 1)}</select></div>
                <div><label class="${LB}">Temperatura mínima (°C)</label><select id="g-tmin" ${ed} class="${IN}">${opcRango(-10, 50, 1)}</select></div>
                <div><label class="${LB}">Temperatura máxima (°C)</label><select id="g-tmax" ${ed} class="${IN}">${opcRango(-10, 50, 1)}</select></div>
                <p class="col-span-2 md:col-span-4 -mt-1 text-[11px] text-gray-500">LC y temperatura son los rangos esperados en campo: en las corridas se marca en rojo cualquier lectura fuera de rango (no se generan lecturas, se capturan las reales).</p>
                <div class="col-span-2 md:col-span-4 mt-1 flex items-center gap-2 text-[11px] font-semibold text-gray-400"><i class="ph ph-receipt"></i> COSTOS Y SEGUIMIENTO</div>

                <div><label class="${LB}">Costo por instrumento c/IVA</label><input id="g-precio" type="number" min="0" step="0.01" ${ed} class="${IN}"></div>
                <div><label class="${LB}">Viáticos</label><input id="g-viaticos" type="number" min="0" step="0.01" ${ed} class="${IN}"></div>
                <div><label class="${LB}">Estatus</label><select id="g-estatus" ${admin} class="${IN}">${Object.entries(ESTATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></div>
                <div class="md:col-span-1" id="g-motivo-wrap"><label class="${LB}">Motivo de cancelación</label><input id="g-motivo" ${admin} class="${IN}"></div>

                <div><label class="${LB}">Fecha de inicio</label><input id="g-fecha" type="date" ${ed} class="${IN}"></div>
                <div><label class="${LB}">Hora de inicio</label><input id="g-hinicio" type="time" ${ed} class="${IN}"></div>
                <div><label class="${LB}">Fecha de término</label><input id="g-ftermino" type="date" ${ed} class="${IN}"></div>
                <div><label class="${LB}">Hora de término</label><input id="g-hfin" type="time" ${ed} class="${IN}"></div>

                <div><label class="${LB}">Tiempo total</label><div id="g-total" class="px-3 py-2 text-sm bg-dark-900/50 border border-dark-700 rounded-lg text-white">—</div></div>
                <div><label class="${LB}">Facturación</label><select id="g-facturacion" ${admin} class="${IN}"><option value="no_facturado">No facturado</option><option value="facturado">Facturado</option></select></div>
                <div><label class="${LB}">Factura</label><input id="g-factura" ${admin} class="${IN}"></div>
                <div class="flex items-end"><label class="flex items-center gap-2 text-sm text-gray-300 pb-2"><input id="g-entregado" type="checkbox" ${admin} class="accent-yellow-500 w-4 h-4"> Dictamen entregado</label></div>

                <div class="col-span-2 md:col-span-4"><label class="${LB}">Observaciones</label><textarea id="g-obs" rows="2" ${ed} class="${IN}"></textarea></div>
                ${DB.puedeEditar() ? `<div class="col-span-2 md:col-span-4 flex justify-end"><button type="submit" class="${BTNY}"><i class="ph ph-floppy-disk"></i> Guardar</button></div>` : ''}
            </form>`;
        $('g-inspector').value = i.inspector_id || ''; $('g-realizo').value = i.realizo_id || '';
        $('g-tipo').value = i.tipo; $('g-fecha').value = i.fecha_inspeccion || '';
        $('g-hinicio').value = hhmm(i.hora_inicio); $('g-ftermino').value = i.fecha_termino || ''; $('g-hfin').value = hhmm(i.hora_fin);
        $('g-inmov').value = i.inmovilizacion ? 'si' : 'no'; $('g-forden').value = i.fecha_orden_servicio || i.fecha_inspeccion || '';
        $('g-verificar').value = i.verificar_instrumentos || 'todos';
        $('g-lcmin').value = String(i.lc_min ?? -1); $('g-lcmax').value = String(i.lc_max ?? 1);
        $('g-tprueba').value = i.visual?.temp_prueba ?? '';
        $('g-tmin').value = String(i.temp_min ?? 20); $('g-tmax').value = String(i.temp_max ?? 23);
        resumenCampo(i);
        $('g-precio').value = i.precio_por_manguera ?? ''; $('g-viaticos').value = i.viaticos ?? '';
        $('g-estatus').value = i.estatus; $('g-facturacion').value = i.facturacion; $('g-factura').value = i.factura || '';
        $('g-entregado').checked = !!i.dictamen_entregado;
        $('g-equipo').value = equipos.some((e) => e.id === i.equipo_id) ? i.equipo_id : '';
        const infoEquipo = () => {
            const e = equipoEfectivo($('g-equipo').value, $('g-realizo').value, $('g-inspector').value);
            const mv = e?.instrumentos?.volumetrico;
            $('g-equipo-info').innerHTML = !e ? '<span class="text-amber-400">Sin equipo: las corridas no se pueden calcular.</span>'
                : !mv ? `<span class="text-amber-400">${esc(e.nombre)} no tiene Medida Volumétrica.</span>`
                : `<span class="text-gray-400">Se usará: ${esc(e.nombre)} · MV ${esc(mv.id_interna || mv.serie || '')}</span>`;
        };
        infoEquipo();
        ['g-equipo', 'g-realizo', 'g-inspector'].forEach((id) => $(id).addEventListener('change', infoEquipo));
        $('g-motivo').value = i.cancelada_motivo || ''; $('g-obs').value = i.observaciones || '';
        const motivo = () => $('g-motivo-wrap').classList.toggle('hidden', $('g-estatus').value !== 'cancelada');
        motivo(); $('g-estatus').addEventListener('change', motivo);
        $('g-estatus').addEventListener('change', () => {
            if ($('g-estatus').value !== 'terminada' || $('g-hfin').disabled) return;
            if (!$('g-ftermino').value) $('g-ftermino').value = hoyISO();
            if (!$('g-hfin').value) { $('g-hfin').value = ahoraHHMM(); toast('Se puso la hora de término actual. Ajústala si no es correcta y da Guardar.'); }
            pintarTotal();
        });
        const minutos = () => minutosEntre($('g-fecha').value, $('g-hinicio').value, $('g-ftermino').value, $('g-hfin').value);
        const pintarTotal = () => { const m = minutos(); $('g-total').textContent = fmtDuracion(m); $('g-total').classList.toggle('text-red-400', m != null && m < 0); };
        pintarTotal();
        ['g-fecha', 'g-hinicio', 'g-ftermino', 'g-hfin'].forEach((id) => $(id).addEventListener('input', pintarTotal));
        $('gen-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const num = (id) => ($(id).value === '' ? null : Number($(id).value));
            const cambios = {
                estatus: $('g-estatus').value, facturacion: $('g-facturacion').value, factura: $('g-factura').value.trim() || null,
                cancelada_motivo: $('g-motivo').value.trim() || null, dictamen_entregado: $('g-entregado').checked,
            };
            if (cambios.facturacion === 'facturado' && !cambios.factura) { toast('Captura el número de factura.', 'warning'); $('g-factura').focus(); return; }
            if (!i.cerrada) {
                const m = minutos();
                if (m != null && m < 0) { toast('La fecha/hora de término es anterior al inicio.', 'error'); return; }
                if ($('g-ftermino').value && $('g-fecha').value && $('g-ftermino').value < $('g-fecha').value) { toast('La fecha de término es anterior a la de inicio.', 'error'); return; }
                if (num('g-lcmin') > num('g-lcmax')) { toast('El LC mínimo es mayor que el máximo.', 'error'); return; }
                if (num('g-tmin') > num('g-tmax')) { toast('La temperatura mínima es mayor que la máxima.', 'error'); return; }
                Object.assign(cambios, {
                    inspector_id: $('g-inspector').value || null, realizo_id: $('g-realizo').value || null, tipo: $('g-tipo').value,
                    equipo_id: $('g-equipo').value || null,
                    fecha_inspeccion: $('g-fecha').value || null, hora_inicio: $('g-hinicio').value || null,
                    fecha_termino: $('g-ftermino').value || null, hora_fin: $('g-hfin').value || null, tiempo_total_min: m,
                    precio_por_manguera: num('g-precio'),
                    viaticos: num('g-viaticos'), observaciones: $('g-obs').value.trim() || null,
                    inmovilizacion: $('g-inmov').value === 'si', fecha_orden_servicio: $('g-forden').value || null,
                    verificar_instrumentos: $('g-verificar').value,
                    lc_min: num('g-lcmin'), lc_max: num('g-lcmax'), temp_min: num('g-tmin'), temp_max: num('g-tmax'),
                    visual: { ...(i.visual || {}), temp_prueba: num('g-tprueba') },
                });
                if (cambios.estatus === 'programada' && cambios.hora_inicio) cambios.estatus = 'en_proceso';
            }
            actualizar(cambios, 'Verificación guardada.');
        });
        pintarDatosDictamen().catch((err) => toast(err.message, 'error'));
    }

    // Resumen de lo capturado en campo: lados, hologramas usados, corridas y LC / temperatura realmente medidos
    async function resumenCampo(i) {
        const el = $('g-resumen');
        try {
            const [inst, holos] = await Promise.all([
                DB.listar('sudi_scfi_instrumentos', { select: 'dispensario, lado, pruebas, holograma_id, distintivo_id, precinto_id', filtros: { inspeccion_id: i.id } }),
                DB.listar('sudi_scfi_hologramas', { select: 'id, tipo', filtros: { inspeccion_id: i.id } }),
            ]);
            if (actual?.id !== i.id || !document.body.contains(el)) return;
            const uniq = (k) => new Set(inst.map((x) => x[k]).filter(Boolean)).size;
            const disp = new Set(inst.map((x) => x.dispensario).filter((x) => x !== null && x !== '')).size;
            const lcs = [], temps = [];
            let conCorridas = 0, practica = 0;
            inst.forEach((x) => {
                const p = x.pruebas;
                if (!p) return;
                if (p.practica) practica++;
                let algo = false;
                ['max', 'med', 'min'].forEach((g) => {
                    (p[g]?.lc || []).forEach((v) => { if (v !== null && v !== '' && !Number.isNaN(Number(v))) { lcs.push(Number(v)); algo = true; } });
                    (p[g]?.temp || []).forEach((v) => { if (v !== null && v !== '' && !Number.isNaN(Number(v))) temps.push(Number(v)); });
                });
                if (algo || p.origen === 'sudi_anterior') conCorridas++;
            });
            const rango = (arr, a, b, u) => {
                if (!arr.length) return '<span class="text-gray-500">sin capturar</span>';
                const mn = Math.min(...arr), mx = Math.max(...arr);
                const fuera = (a !== null && a !== undefined && mn < Number(a)) || (b !== null && b !== undefined && mx > Number(b));
                return `<b class="${fuera ? 'text-red-400' : 'text-white'}">${fmtNum(mn)} a ${fmtNum(mx)}${u}</b>${fuera ? ' <span class="text-red-400">(fuera del rango esperado)</span>' : ''}`;
            };
            const n = inst.length;
            const item = (k, v) => `<span class="whitespace-nowrap">${k}: <b class="text-white">${v}</b></span>`;
            el.innerHTML = !n ? '<span class="text-amber-400"><i class="ph ph-warning"></i> Sin lados capturados: captura los lados y hologramas en la pestaña "Lados y hologramas".</span>'
                : `<div class="flex flex-wrap gap-x-4 gap-y-1">
                    ${item('Dispensarios', fmtNum(disp))}${item('Lados', fmtNum(n))}
                    ${item('Flexogramas', `${fmtNum(uniq('holograma_id'))}/${fmtNum(n)}`)}${item('Distintivos', `${fmtNum(uniq('distintivo_id'))}/${fmtNum(n)}`)}${item('Precintos', fmtNum(uniq('precinto_id')))}
                    ${item('Hologramas ligados', fmtNum(holos.length))}
                    <span class="whitespace-nowrap">Corridas: <b class="${conCorridas === n ? 'text-emerald-400' : 'text-amber-400'}">${fmtNum(conCorridas)} de ${fmtNum(n)} lados</b></span>
                   </div>
                   <div class="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                    <span>LC medido: ${rango(lcs, i.lc_min, i.lc_max, ' div')}</span>
                    <span>Temperatura medida: ${rango(temps, i.temp_min, i.temp_max, ' °C')}</span>
                    ${practica ? `<span class="text-red-400 font-semibold">${fmtNum(practica)} lado(s) con datos de PRÁCTICA</span>` : ''}
                   </div>`;
        } catch (err) { el.innerHTML = `<span class="text-red-400">${esc(err.message)}</span>`; }
    }

    // ---- Datos para el dictamen (Calidad / Gestoría): visitado y domicilio de la estación ----
    const opcRango = (a, b, paso) => { let o = ''; for (let x = a; x <= b; x += paso) o += `<option value="${x}">${x.toFixed(2)}</option>`; return o; };
    async function pintarDatosDictamen() {
        const i = actual;
        const panel = document.querySelector('[data-panel="general"]');
        const puede = DB.puedeEditar();
        const dis = puede ? '' : 'disabled';
        const box = document.createElement('form');
        box.id = 'dic-form';
        box.className = 'mt-6 border border-pink-500/30 bg-pink-500/5 rounded-xl p-4 grid grid-cols-2 md:grid-cols-4 gap-3';
        box.innerHTML = `
            <div class="col-span-2 md:col-span-4 flex items-center gap-2 text-[11px] font-semibold text-pink-400"><i class="ph ph-clipboard-text"></i> DATOS PARA EL DICTAMEN (CALIDAD · antes de generar el dictamen)</div>
            <div class="col-span-2"><label class="${LB}">Nombre del visitado / solicitante</label><input id="d-visitado" ${dis} class="${IN}" placeholder="Encargado de la estación"></div>
            <div class="col-span-2"><label class="${LB}">Dirección (calle y número)</label><input id="d-direccion" ${dis} class="${IN}"></div>
            <div><label class="${LB}">Colonia</label><input id="d-colonia" ${dis} class="${IN}"></div>
            <div><label class="${LB}">C.P.</label><input id="d-cp" ${dis} class="${IN}"></div>
            <div><label class="${LB}">Municipio</label><input id="d-municipio" ${dis} class="${IN}"></div>
            <div><label class="${LB}">Estado</label><input id="d-estado" ${dis} class="${IN}"></div>
            <p class="col-span-2 md:col-span-3 text-[11px] text-gray-500">La dirección se guarda en el catálogo de la estación (también la usan el Portal y la Solicitud). Razón social, RFC, PL, dispensarios y mangueras se capturan en Catálogos → Clientes → Estaciones.</p>
            ${puede ? `<div class="flex justify-end items-end"><button type="submit" class="${BTN} bg-pink-500 text-white hover:bg-pink-400"><i class="ph ph-floppy-disk"></i> Guardar datos</button></div>` : ''}`;
        panel.appendChild(box);
        let est = {};
        if (i.estacion_id) {
            const r = await DB.sb.from('estaciones_servicio').select('id, direccion, colonia, codigo_postal, municipio, estado, encargado').eq('id', i.estacion_id).maybeSingle();
            est = r.data || {};
        }
        if (!document.body.contains(box)) return;
        $('d-visitado').value = i.visitado || est.encargado || '';
        $('d-direccion').value = est.direccion || ''; $('d-colonia').value = est.colonia || ''; $('d-cp').value = est.codigo_postal || '';
        $('d-municipio').value = est.municipio || ''; $('d-estado').value = est.estado || '';
        box.addEventListener('submit', async (e) => {
            e.preventDefault();
            const val = (id) => $(id).value.trim() || null;
            try {
                if (i.estacion_id) {
                    const { error } = await DB.sb.from('estaciones_servicio').update({
                        direccion: val('d-direccion'), colonia: val('d-colonia'), codigo_postal: val('d-cp'), municipio: val('d-municipio'), estado: val('d-estado'),
                    }).eq('id', i.estacion_id);
                    if (error) throw new Error('No se pudo guardar la dirección de la estación: ' + DB.mensajeError(error));
                }
                await actualizar({ visitado: val('d-visitado') }, 'Datos para el dictamen guardados.');
            } catch (err) { toast(err.message, 'error'); }
        });
    }

    // ---- Equipo patrón ----
    function opcionesEquipos() {
        return '<option value="">Automático (el del verificador)</option>' + equipos.map((e) => {
            const mv = e.instrumentos?.volumetrico;
            return `<option value="${e.id}">${esc(e.nombre || 'Equipo')}${mv ? ` · MV ${esc(mv.id_interna || mv.serie || '')}` : ' · sin MV'}</option>`;
        }).join('');
    }
    function equipoEfectivo(elegido, realizo, inspector) {
        return (elegido && equipos.find((e) => e.id === elegido)) || equipos.find((e) => e.verificador_id === realizo) || equipos.find((e) => e.verificador_id === inspector) || null;
    }

    // ---- Lados y hologramas ----
    async function cargarFoliosInspector() {
        const ids = [actual.inspector_id, actual.realizo_id].filter(Boolean);
        foliosInsp = { flexograma: [], inicial: [], distintivo: [], precinto: [] };
        if (!ids.length) return;
        for (let desde = 0; ; desde += 1000) {
            const { data, error } = await DB.sb.from('sudi_scfi_hologramas').select('tipo, folio')
                .in('inspector_id', ids).eq('estado', 'asignado').order('folio').range(desde, desde + 999);
            if (error) throw new Error(DB.mensajeError(error));
            data.forEach((h) => foliosInsp[h.tipo]?.push(Number(h.folio)));
            if (data.length < 1000) break;
        }
    }

    async function cargarLados() {
        const [inst, holos] = await Promise.all([
            DB.listar('sudi_scfi_instrumentos', { filtros: { inspeccion_id: actual.id }, orden: 'orden' }),
            DB.listar('sudi_scfi_hologramas', { select: 'id, tipo, folio', filtros: { inspeccion_id: actual.id } }),
        ]);
        const porId = Object.fromEntries(holos.map((h) => [h.id, h]));
        lados = inst.map((x) => ({
            id: x.id, pruebas: x.pruebas || null,
            manguera_id: x.manguera_id, dispensario: x.dispensario ?? '', lado: x.lado || '', combustible: x.combustible || '',
            marca: x.marca || '', modelo: x.modelo || '', serie: x.serie || '', resultado: x.resultado || 'aprueba',
            flexograma: porId[x.holograma_id]?.folio ?? '', distintivo: porId[x.distintivo_id]?.folio ?? '', precinto: porId[x.precinto_id]?.folio ?? '',
            revision_calidad: x.revision_calidad || '', comentarios: x.comentarios || '',
        }));
    }

    async function pintarLados() {
        const panel = document.querySelector('[data-panel="lados"]');
        if (!lados) {
            ladosSinGuardar = false;
            panel.innerHTML = '<p class="text-sm text-gray-500"><i class="ph ph-spinner animate-spin"></i> Cargando lados...</p>';
            try { await Promise.all([cargarLados(), cargarFoliosInspector()]); } catch (err) { panel.innerHTML = `<p class="text-red-400 text-sm">${esc(err.message)}</p>`; return; }
        }
        const ro = !puedeCapturar(actual) || actual.cerrada || actual.estatus === 'cancelada';
        const dis = ro ? 'disabled' : '';
        const flexTipo = actual.tipo === 'inicial' ? 'inicial' : 'flexograma';
        const cel = 'px-2 py-1.5 text-xs bg-dark-900 border border-dark-700 rounded text-white w-full focus:outline-none focus:border-brand-yellow disabled:opacity-70';
        panel.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
                <p class="text-xs text-gray-400">Folios disponibles del inspector: <b class="text-white">${fmtNum(foliosInsp[flexTipo].length)}</b> flexogramas${flexTipo === 'inicial' ? ' iniciales' : ''} ·
                    <b class="text-white">${fmtNum(foliosInsp.distintivo.length)}</b> distintivos · <b class="text-white">${fmtNum(foliosInsp.precinto.length)}</b> precintos</p>
                ${ro ? '' : `<div class="flex flex-wrap gap-2">
                    <button type="button" id="l-cargar" class="${BTN2}"><i class="ph ph-gas-pump"></i> Cargar de la estación</button>
                    <button type="button" id="l-agregar" class="${BTN2}"><i class="ph ph-plus"></i> Agregar lado</button>
                    <button type="button" id="l-llenar" class="${BTN2}"><i class="ph ph-magic-wand"></i> Llenar folios</button>
                    <button type="button" id="l-guardar" class="${BTNY}"><i class="ph ph-floppy-disk"></i> Guardar lados</button></div>`}
            </div>
            ${!ro ? `<p id="l-singuardar" class="${ladosSinGuardar ? '' : 'hidden '}mb-3 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/40 rounded-lg px-3 py-2"><i class="ph ph-warning"></i> <b>Cambios sin guardar.</b> Da "Guardar lados": mientras no se guarden, el dictamen sale sin instrumentos, los folios no se marcan como usados y no se pueden capturar corridas.</p>` : ''}
            <datalist id="dl-flex">${foliosInsp[flexTipo].slice(0, 500).map((f) => `<option value="${fmtFolio(flexTipo, f)}">`).join('')}</datalist>
            <datalist id="dl-dist">${foliosInsp.distintivo.slice(0, 500).map((f) => `<option value="${fmtFolio('distintivo', f)}">`).join('')}</datalist>
            <datalist id="dl-prec">${foliosInsp.precinto.slice(0, 500).map((f) => `<option value="${fmtFolio('precinto', f)}">`).join('')}</datalist>
            <div class="overflow-x-auto border border-dark-700 rounded-xl">
                <table class="w-full text-left min-w-[1400px]">
                    <thead class="bg-dark-900 text-[11px] uppercase text-gray-400"><tr>
                        ${['#', 'Disp.', 'Lado', 'Corridas', 'Combustible', 'Marca', 'Modelo', 'Serie', 'Flexograma', 'Distintivo', 'Precinto', 'Resultado', ''].map((h) => `<th class="px-2 py-2 font-semibold">${h}</th>`).join('')}
                    </tr></thead>
                    <tbody>
                        ${lados.length ? lados.map((l, n) => `
                        <tr data-l="${n}" class="border-t border-dark-700">
                            <td class="px-2 py-1.5 text-xs text-gray-500">${n + 1}</td>
                            <td class="px-1 w-16"><input ${dis} data-k="dispensario" value="${esc(l.dispensario)}" class="${cel}"></td>
                            <td class="px-1 w-14"><input ${dis} data-k="lado" value="${esc(l.lado)}" maxlength="3" class="${cel} uppercase text-center"></td>
                            <td class="px-1 w-24 whitespace-nowrap">${botonCorridas(l, n)}</td>
                            <td class="px-1"><input ${dis} data-k="combustible" value="${esc(l.combustible)}" class="${cel}"></td>
                            <td class="px-1"><input ${dis} data-k="marca" value="${esc(l.marca)}" class="${cel}"></td>
                            <td class="px-1 min-w-[170px]"><input ${dis} data-k="modelo" value="${esc(l.modelo)}" title="${esc(l.modelo)}" class="${cel}"></td>
                            <td class="px-1 min-w-[140px]"><input ${dis} data-k="serie" value="${esc(l.serie)}" title="${esc(l.serie)}" class="${cel}"></td>
                            <td class="px-1 w-44"><input ${dis} data-k="flexograma" list="dl-flex" value="${l.flexograma !== '' ? esc(fmtFolio(flexTipo, l.flexograma)) : ''}" class="${cel} font-mono"></td>
                            <td class="px-1 w-28"><input ${dis} data-k="distintivo" list="dl-dist" value="${l.distintivo !== '' ? esc(fmtFolio('distintivo', l.distintivo)) : ''}" class="${cel} font-mono"></td>
                            <td class="px-1 w-32"><input ${dis} data-k="precinto" list="dl-prec" value="${l.precinto !== '' ? esc(fmtFolio('precinto', l.precinto)) : ''}" class="${cel} font-mono"></td>
                            <td class="px-1 w-28"><select ${dis} data-k="resultado" class="${cel}"><option value="aprueba" ${l.resultado !== 'rechaza' ? 'selected' : ''}>Aprueba</option><option value="rechaza" ${l.resultado === 'rechaza' ? 'selected' : ''}>Rechaza</option></select></td>
                            <td class="px-1 w-8">${ro ? '' : `<button type="button" data-quitar="${n}" class="text-gray-500 hover:text-red-400" title="Quitar"><i class="ph ph-trash"></i></button>`}</td>
                        </tr>`).join('') : '<tr><td colspan="13" class="py-8 text-center text-sm text-gray-500">Sin lados capturados. Usa "Cargar de la estación" o "Agregar lado".</td></tr>'}
                    </tbody>
                </table>
            </div>
            <p class="text-[11px] text-gray-500 mt-3">Al guardar, los folios quedan como <b>usados</b> con este dictamen (${esc(actual.folio)}) y ligados a su manguera. Si quitas un lado, sus folios regresan al inspector. Las corridas se capturan por lado ya guardado.</p>`;
        panel.querySelectorAll('[data-corridas]').forEach((b) => b.addEventListener('click', () => abrirCorridas(Number(b.dataset.corridas), ro)));
        if (ro) return;
        panel.querySelector('table')?.addEventListener('input', () => { ladosSinGuardar = true; $('l-singuardar')?.classList.remove('hidden'); });
        $('l-agregar').addEventListener('click', () => {
            leerLados();
            const ult = lados[lados.length - 1] || {};
            lados.push({ lado: siguienteLado(), resultado: 'aprueba', flexograma: '', distintivo: '', precinto: '', dispensario: ult.dispensario || '', combustible: '', marca: ult.marca || '', modelo: ult.modelo || '', serie: ult.serie || '' });
            llenarFolios({ silencioso: true });
            ladosSinGuardar = true;
            pintarLados();
        });
        $('l-cargar').addEventListener('click', cargarDeEstacion);
        $('l-llenar').addEventListener('click', llenarFolios);
        $('l-guardar').addEventListener('click', guardarLados);
        panel.querySelectorAll('[data-quitar]').forEach((b) => b.addEventListener('click', () => { leerLados(); lados.splice(Number(b.dataset.quitar), 1); ladosSinGuardar = true; pintarLados(); }));
    }

    // ---- Corridas metrológicas por lado (JS/corridas-scfi.js, SQL 0021) ----
    function botonCorridas(l, n) {
        const p = l.pruebas;
        const malo = p && (p.cumple_emt === false || p.cumple_rep === false);
        const cls = !l.id ? 'text-gray-600 cursor-not-allowed' : !p ? 'text-gray-300 hover:text-brand-yellow' : malo ? 'text-red-400 hover:text-red-300' : 'text-emerald-400 hover:text-emerald-300';
        const txt = !p ? 'Capturar' : malo ? 'No cumple' : 'Capturadas';
        return `<button type="button" data-corridas="${n}" class="text-xs font-semibold inline-flex items-center gap-1 ${cls}" title="${l.id ? '3 gastos × 3 corridas' : 'Guarda los lados primero'}"><i class="ph ${p ? 'ph-check-circle' : 'ph-flask'}"></i> ${txt}</button>`;
    }

    const RUTA_CORRIDAS = (document.currentScript?.src || '').replace(/inspecciones\.js(\?.*)?$/, 'corridas-scfi.js');
    function cargarCorridas() {
        if (window.SUDICorridas) return Promise.resolve();
        return new Promise((ok, mal) => {
            const sc = document.createElement('script');
            sc.src = `${RUTA_CORRIDAS || '../JS/corridas-scfi.js'}?v=${Date.now()}`;
            sc.onload = ok; sc.onerror = () => mal(new Error('No se encontró JS/corridas-scfi.js. Súbelo al repositorio.'));
            document.head.appendChild(sc);
        });
    }

    async function abrirCorridas(n, ro) {
        const l = lados[n];
        if (!l?.id) { toast('Primero da "Guardar lados"; después captura las corridas.', 'warning'); return; }
        if (!ro) leerLados();
        try {
            await cargarCorridas();
            SUDICorridas.abrir({ DB, inspeccion: actual, lado: l, soloLectura: ro, onGuardado: () => pintarLados() });
        } catch (err) { toast(err.message, 'error'); }
    }

    // ---- Verificación visual (como el SUDI anterior): dispensarios con norma y gastos + 12 puntos ----
    const PUNTOS_VISUAL = [
        'Condiciones que generen desperfectos. (9.2)',
        'Leyendas información importante para el consumidor. (9.2)',
        'Tipo de producto a despachar en forma clara y precisa. (9.2)',
        'Dispositivos contador o conmutador debe marcar ceros y debe indicar como mínimo el volumen de combustible líquido despachado, el precio por litro y el importe de la venta. (9.2)',
        'Carátula indicadora. (9.2.2 y 5.3.2.3)',
        'Mecanismo de ajuste. (9.2.2 y 5.3.3)',
        'Mangueras de descarga. (9.2.4.1)',
        'Limpieza equipo patrón UVA',
        'Marcado de alcance de medición en gasto volumétrico para el cual está diseñado (solo dispensarios). Elemento primario de medición. (8.1 y 9.3.2)',
        'Alcance medición declarado (9.3.2). Solo aprobaciones NOM-005-SCFI-2011',
        'Instrumentos de norma 2005',
        'Nivelación de la medida volumétrica 7.2.4.1',
    ];
    const normS = (s) => String(s ?? '').toUpperCase().replace(/\s+/g, '');
    function ventana(html) {
        const wrap = document.createElement('div');
        wrap.className = 'fixed inset-0 z-[100000] bg-black/70 backdrop-blur-sm flex items-start justify-center p-3 overflow-y-auto';
        wrap.innerHTML = html;
        document.body.appendChild(wrap);
        wrap.querySelectorAll('[data-v-cerrar]').forEach((b) => b.addEventListener('click', () => wrap.remove()));
        return wrap;
    }

    async function abrirVisual() {
        const ro = !puedeCapturar(actual) || actual.cerrada || actual.estatus === 'cancelada';
        let disps = [];
        try {
            if (!lados) await cargarLados();
            if (actual.estacion_id) disps = await DB.listar('sudi_estacion_dispensarios', { filtros: { estacion_id: actual.estacion_id, activo: true } }).catch(() => []);
        } catch (err) { toast(err.message, 'error'); return; }
        const grupos = [];
        lados.forEach((l) => {
            const k = normS(l.serie) || `D${l.dispensario}`;
            let g = grupos.find((x) => x.k === k);
            if (!g) { g = { k, serie: l.serie, marca: l.marca, modelo: l.modelo, n: 0, cat: disps.find((d) => normS(d.serie) && normS(d.serie) === normS(l.serie)) || null }; grupos.push(g); }
            g.n++;
        });
        if (!grupos.length) disps.forEach((d) => grupos.push({ k: normS(d.serie), serie: d.serie, marca: d.marca, modelo: d.modelo, n: '—', cat: d }));
        const pv = actual.visual?.puntos || {};
        const marcado = (n) => (pv[n] === undefined ? true : !!pv[n]);
        const dis = ro ? 'disabled' : '';
        const cel = 'px-2 py-1 text-xs bg-dark-900 border border-dark-700 rounded text-white w-full disabled:opacity-70';
        const wrap = ventana(`
            <div class="bg-dark-800 border border-dark-700 rounded-2xl w-full max-w-4xl my-4">
                <div class="flex items-center justify-between px-5 py-4 border-b border-dark-700">
                    <div><p class="text-white font-bold">Verificación ${esc(actual.folio)} · Verificación visual</p>
                        <p class="text-[11px] text-gray-400">${esc(actual.razon_social || '')} · Estación ${esc(actual.estacion_nombre || '')} ${esc(actual.permiso || '')}</p></div>
                    <button type="button" data-v-cerrar class="text-gray-400 hover:text-white text-xl"><i class="ph ph-x"></i></button>
                </div>
                <div class="p-5 space-y-4">
                    <p class="text-sm text-white font-semibold">Dispensarios</p>
                    <div class="overflow-x-auto border border-dark-700 rounded-xl"><table class="w-full text-xs min-w-[700px]">
                        <thead class="bg-dark-900 text-gray-400"><tr>${['Serie', 'Marca', 'Modelo', 'Norma', 'Mangueras', 'Gasto Min (L/min)', 'Gasto Max (L/min)'].map((h) => `<th class="px-2 py-2 text-left">${h}</th>`).join('')}</tr></thead>
                        <tbody>${grupos.length ? grupos.map((g, gi) => `<tr class="border-t border-dark-700" data-vg="${gi}">
                            <td class="px-2 py-1.5 text-white">${esc(g.serie || '—')}</td><td class="px-2 text-gray-300">${esc(g.marca || '')}</td><td class="px-2 text-gray-300">${esc(g.modelo || '')}</td>
                            <td class="px-1 w-24"><select ${dis || (g.cat ? '' : 'disabled')} data-v="norma" class="${cel}"><option value="">—</option>${['2005', '2011', '2017'].map((n) => `<option ${String(g.cat?.norma || '') === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
                            <td class="px-2 text-gray-300">${esc(g.n)}</td>
                            <td class="px-1 w-28"><input ${dis || (g.cat ? '' : 'disabled')} data-v="gasto_min" type="number" step="0.01" min="0" value="${esc(g.cat?.gasto_min ?? '')}" placeholder="No aplica" class="${cel}"></td>
                            <td class="px-1 w-28"><input ${dis || (g.cat ? '' : 'disabled')} data-v="gasto_max" type="number" step="0.01" min="0" value="${esc(g.cat?.gasto_max ?? '')}" placeholder="No aplica" class="${cel}"></td></tr>`).join('')
                            : '<tr><td colspan="7" class="py-6 text-center text-gray-500">Sin dispensarios. Carga los lados en "Lados y hologramas".</td></tr>'}</tbody>
                    </table></div>
                    ${grupos.some((g) => !g.cat) ? '<p class="text-[11px] text-amber-400">Hay dispensarios que no están en el catálogo de la estación: su norma y gastos se capturan en Catálogos → Clientes → Estaciones → Dispensarios.</p>' : ''}
                    <p class="text-sm text-white font-semibold">CUMPLE CON:</p>
                    <div class="space-y-1.5">${PUNTOS_VISUAL.map((t, n) => `<label class="flex items-start gap-3 text-sm text-gray-300 cursor-pointer"><input type="checkbox" ${dis} data-p="${n + 1}" ${marcado(n + 1) ? 'checked' : ''} class="accent-yellow-500 w-4 h-4 mt-0.5"><span><b class="text-white">${n + 1}</b> ${esc(t)}</span></label>`).join('')}</div>
                </div>
                <div class="flex justify-end gap-2 px-5 py-4 border-t border-dark-700">
                    <button type="button" data-v-cerrar class="${BTN2}">${ro ? 'Cerrar' : 'Cancelar'}</button>
                    ${ro ? '' : `<button type="button" id="v-guardar" class="${BTNY}"><i class="ph ph-floppy-disk"></i> Guardar y continuar</button>`}
                </div>
            </div>`);
        wrap.querySelector('#v-guardar')?.addEventListener('click', async (ev) => {
            const btn = ev.currentTarget;
            btn.disabled = true;
            const numV = (x) => (x === '' ? null : Number(x));
            let avisoCat = '';
            for (const tr of wrap.querySelectorAll('[data-vg]')) {
                const g = grupos[Number(tr.dataset.vg)];
                if (!g.cat) continue;
                const val = (k) => tr.querySelector(`[data-v="${k}"]`).value;
                const cambios = { norma: val('norma') || null, gasto_min: numV(val('gasto_min')), gasto_max: numV(val('gasto_max')) };
                if (cambios.norma === (g.cat.norma ?? null) && cambios.gasto_min === (g.cat.gasto_min ?? null) && cambios.gasto_max === (g.cat.gasto_max ?? null)) continue;
                try { await DB.actualizar('sudi_estacion_dispensarios', g.cat.id, cambios); Object.assign(g.cat, cambios); } catch (err) { avisoCat = err.message; }
            }
            if (avisoCat) toast(`No se pudo guardar la norma/gastos en el catálogo (${avisoCat}). Pide a un gerente que lo capture.`, 'warning');
            const puntos = {};
            wrap.querySelectorAll('[data-p]').forEach((c) => { puntos[c.dataset.p] = c.checked; });
            const cambios = { visual: { ...(actual.visual || {}), puntos, guardado: new Date().toISOString() }, etapa_visual: true };
            if (actual.estatus === 'programada') cambios.estatus = 'en_proceso';
            const ok = await actualizar(cambios, 'Verificación visual guardada.');
            if (ok) wrap.remove(); else btn.disabled = false;
        });
    }

    // ---- Verificación final (como el SUDI anterior): resumen de corridas por manguera antes de cerrar ----
    async function abrirFinal() {
        const ro = !puedeCapturar(actual) || actual.cerrada || actual.estatus === 'cancelada';
        let pat = null;
        try {
            if (!lados) await cargarLados();
            await cargarCorridas();
            pat = await SUDICorridas.patron(DB, actual).catch(() => null);
        } catch (err) { toast(err.message, 'error'); return; }
        const filasF = lados.map((l) => {
            const c = !l.pruebas ? null : l.pruebas.origen === 'sudi_anterior' ? l.pruebas : SUDICorridas.calcular(l.pruebas, pat);
            const p = c && c.e_max !== null ? c : null;   // corridas guardadas pero vacías = sin capturar
            const ok = p && p.cumple_emt !== false && p.cumple_rep !== false && p.e_max !== null;
            return { l, p, ok };
        });
        const sin = filasF.filter((x) => !x.p).length;
        const malos = filasF.filter((x) => x.p && !x.ok).length;
        const flexTipo = actual.tipo === 'inicial' ? 'inicial' : 'flexograma';
        const f2 = (x) => (x === null || x === undefined ? '—' : Number(x).toFixed(2));
        const wrap = ventana(`
            <div class="bg-dark-800 border border-dark-700 rounded-2xl w-full max-w-5xl my-4">
                <div class="flex items-center justify-between px-5 py-4 border-b border-dark-700">
                    <div><p class="text-white font-bold">Verificación ${esc(actual.folio)} · Verificación final</p>
                        <p class="text-[11px] text-gray-400">${esc(actual.razon_social || '')} · ${fmtFechaLarga(actual.fecha_inspeccion)}</p></div>
                    <button type="button" data-v-cerrar class="text-gray-400 hover:text-white text-xl"><i class="ph ph-x"></i></button>
                </div>
                <div class="p-5 space-y-3">
                    ${sin ? `<p class="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">${sin} manguera(s) sin corridas capturadas.</p>` : ''}
                    ${malos ? `<p class="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">${malos} manguera(s) NO cumplen: revisa si deben quedar como "Rechaza".</p>` : ''}
                    <div class="overflow-x-auto border border-dark-700 rounded-xl"><table class="w-full text-xs min-w-[860px]">
                        <thead class="bg-dark-900 text-gray-400"><tr>${['Disp.', 'Lado', 'Producto', 'Serie', 'Flexograma', 'Distintivo', 'Precinto', 'E máx (mL)', 'E.Rep (mL)', 'Corridas', 'Resultado'].map((h) => `<th class="px-2 py-2 text-left">${h}</th>`).join('')}</tr></thead>
                        <tbody>${filasF.map(({ l, p, ok }) => `<tr class="border-t border-dark-700">
                            <td class="px-2 py-1.5 text-white">${esc(l.dispensario)}</td><td class="px-2 text-white">${esc(l.lado)}</td><td class="px-2 text-gray-300">${esc(l.combustible)}</td><td class="px-2 text-gray-300">${esc(l.serie)}</td>
                            <td class="px-2 font-mono text-gray-300">${l.flexograma !== '' ? esc(fmtFolio(flexTipo, l.flexograma)) : '—'}</td><td class="px-2 font-mono text-gray-300">${l.distintivo !== '' ? esc(fmtFolio('distintivo', l.distintivo)) : '—'}</td><td class="px-2 font-mono text-gray-300">${l.precinto !== '' ? esc(fmtFolio('precinto', l.precinto)) : '—'}</td>
                            <td class="px-2 text-right text-white">${f2(p?.e_max)}</td><td class="px-2 text-right text-white">${f2(p?.rep_resultado)}</td>
                            <td class="px-2 ${!p ? 'text-amber-400' : ok ? 'text-emerald-400' : 'text-red-400'} font-semibold">${!p ? 'Sin capturar' : ok ? 'Cumple' : 'No cumple'}</td>
                            <td class="px-2 ${l.resultado === 'rechaza' ? 'text-red-400' : 'text-emerald-400'}">${l.resultado === 'rechaza' ? 'Rechaza' : 'Aprueba'}</td></tr>`).join('') || '<tr><td colspan="11" class="py-6 text-center text-gray-500">Sin lados capturados.</td></tr>'}</tbody>
                    </table></div>
                    <p class="text-[11px] text-gray-500">Las corridas se capturan en "Lados y hologramas" → Corridas. Este resumen usa las mismas fórmulas del dictamen.</p>
                </div>
                <div class="flex justify-end gap-2 px-5 py-4 border-t border-dark-700">
                    <button type="button" data-v-cerrar class="${BTN2}">Cerrar</button>
                    ${ro ? '' : `<button type="button" id="vf-marcar" class="${BTNY}"><i class="ph ph-check"></i> ${actual.etapa_final ? 'Quitar verificación final' : 'Marcar verificación final'}</button>`}
                </div>
            </div>`);
        wrap.querySelector('#vf-marcar')?.addEventListener('click', async () => {
            const cambios = { etapa_final: !actual.etapa_final };
            if (actual.estatus === 'programada') cambios.estatus = 'en_proceso';
            Object.assign(cambios, cambios.etapa_final ? horaFinAuto() : {});
            if (await actualizar(cambios, cambios.etapa_final ? 'Verificación final marcada.' : 'Verificación final desmarcada.')) wrap.remove();
        });
    }

    function siguienteLado() {
        const usados = lados.map((l) => l.lado);
        for (let c = 65; c <= 90; c++) { const l = String.fromCharCode(c); if (!usados.includes(l)) return l; }
        return '';
    }

    function leerLados() {
        document.querySelectorAll('[data-panel="lados"] [data-l]').forEach((tr) => {
            const l = lados[Number(tr.dataset.l)];
            tr.querySelectorAll('[data-k]').forEach((el) => {
                const k = el.dataset.k;
                l[k] = ['flexograma', 'distintivo', 'precinto'].includes(k) ? (leerFolio(el.value) ?? '') : el.value.trim();
            });
            l.lado = String(l.lado || '').toUpperCase();
        });
    }

    // Trae dispensarios y mangueras de la estación; deja elegir cuáles se calibran (como en el SUDI anterior)
    // y propone en automático flexograma, distintivo y precinto con los folios del inspector.
    async function cargarDeEstacion() {
        if (!actual.estacion_id) { toast('La verificación no tiene estación.', 'error'); return; }
        try {
            const m = await DB.listar('sudi_v_estacion_mangueras', { filtros: { estacion_id: actual.estacion_id }, orden: ['dispensario', 'orden'] });
            if (!m.length) { toast('La estación no tiene dispensarios capturados. Agrégalos en Catálogos → Clientes → Estaciones, o captura los lados aquí.', 'warning'); return; }
            leerLados();
            const elegidas = await elegirMangueras(m);
            if (!elegidas) return;
            const prev = lados;
            lados = elegidas.map((x) => {
                const ya = prev.find((p) => p.manguera_id === x.manguera_id);
                return ya || { manguera_id: x.manguera_id, dispensario: x.dispensario, lado: x.lado, combustible: x.combustible, marca: x.marca || '', modelo: x.modelo || '', serie: x.serie || '', resultado: 'aprueba', flexograma: '', distintivo: '', precinto: '' };
            });
            const n = llenarFolios({ silencioso: true });
            ladosSinGuardar = true;
            pintarLados();
            toast(`${lados.length} lado(s) cargados${n ? ` y ${n} folio(s) propuestos` : ''}. Revisa y da "Guardar lados".`);
        } catch (err) { toast(err.message, 'error'); }
    }

    // Selector de dispensarios / mangueras. Resuelve con la lista elegida o null si se cancela.
    function elegirMangueras(m) {
        return new Promise((resolver) => {
            const yaIds = new Set((lados || []).map((l) => l.manguera_id).filter(Boolean));
            const marcadaIni = (x) => (yaIds.size ? yaIds.has(x.manguera_id) : true);
            const grupos = [];
            m.forEach((x, i) => {
                const k = `${x.dispensario ?? ''}|${x.serie ?? ''}`;
                let g = grupos.find((y) => y.k === k);
                if (!g) { g = { k, dispensario: x.dispensario, serie: x.serie, marca: x.marca, modelo: x.modelo, items: [] }; grupos.push(g); }
                g.items.push({ ...x, i });
            });
            const wrap = document.createElement('div');
            wrap.className = 'fixed inset-0 z-[100000] bg-black/70 backdrop-blur-sm flex items-start justify-center p-3 overflow-y-auto';
            wrap.innerHTML = `
                <div class="bg-dark-800 border border-dark-700 rounded-2xl w-full max-w-3xl my-4">
                    <div class="flex items-center justify-between px-5 py-4 border-b border-dark-700">
                        <div><p class="text-white font-bold">Dispensarios y mangueras a calibrar</p>
                            <p class="text-[11px] text-gray-400">Marca el dispensario completo o solo las mangueras que se van a verificar.</p></div>
                        <button type="button" data-m-cerrar class="text-gray-400 hover:text-white text-xl"><i class="ph ph-x"></i></button>
                    </div>
                    <div class="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
                        ${grupos.map((g, gi) => `
                        <div class="border border-dark-700 rounded-xl">
                            <label class="flex items-center gap-3 px-4 py-2.5 bg-dark-900 rounded-t-xl cursor-pointer">
                                <input type="checkbox" data-g="${gi}" class="accent-yellow-500 w-4 h-4">
                                <span class="text-sm text-white font-semibold">Dispensario ${esc(g.dispensario ?? '—')}</span>
                                <span class="text-sm text-gray-300">${esc(g.marca || '')} ${esc(g.modelo || '')} · Serie ${esc(g.serie || '—')} · ${g.items.length} manguera(s)</span>
                            </label>
                            <div class="grid grid-cols-2 md:grid-cols-4 gap-2 p-3">
                                ${g.items.map((x) => `<label class="flex items-center gap-2 text-xs text-gray-300 bg-dark-900/60 border border-dark-700 rounded-lg px-3 py-2 cursor-pointer">
                                    <input type="checkbox" data-m="${x.i}" data-mg="${gi}" ${marcadaIni(x) ? 'checked' : ''} class="accent-yellow-500 w-4 h-4">
                                    <span class="text-sm"><b class="text-white">Lado ${esc(x.lado || '—')}</b> · ${esc(x.combustible || 'Sin combustible')}</span></label>`).join('')}
                            </div>
                        </div>`).join('')}
                    </div>
                    <div class="flex items-center justify-between gap-2 px-5 py-4 border-t border-dark-700">
                        <p id="m-cuenta" class="text-xs text-gray-400"></p>
                        <div class="flex gap-2">
                            <button type="button" data-m-cerrar class="px-4 py-2 text-sm rounded-lg font-semibold bg-dark-900 border border-dark-700 text-gray-300 hover:text-white">Cancelar</button>
                            <button type="button" id="m-ok" class="px-4 py-2 text-sm rounded-lg font-semibold bg-brand-yellow text-dark-900 hover:bg-yellow-400 inline-flex items-center gap-2"><i class="ph ph-check"></i> Cargar seleccionadas</button>
                        </div>
                    </div>
                </div>`;
            document.body.appendChild(wrap);
            const cajasDe = (gi) => [...wrap.querySelectorAll(`[data-mg="${gi}"]`)];
            const refrescar = () => {
                grupos.forEach((g, gi) => {
                    const c = cajasDe(gi), on = c.filter((x) => x.checked).length;
                    const gb = wrap.querySelector(`[data-g="${gi}"]`);
                    gb.checked = on === c.length; gb.indeterminate = on > 0 && on < c.length;
                });
                const n = wrap.querySelectorAll('[data-m]:checked').length;
                wrap.querySelector('#m-cuenta').textContent = `${n} de ${m.length} manguera(s) seleccionadas`;
            };
            wrap.addEventListener('change', (e) => {
                if (e.target.matches('[data-g]')) cajasDe(e.target.dataset.g).forEach((x) => { x.checked = e.target.checked; });
                refrescar();
            });
            const fin = (v) => { wrap.remove(); resolver(v); };
            wrap.querySelectorAll('[data-m-cerrar]').forEach((b) => b.addEventListener('click', () => fin(null)));
            wrap.querySelector('#m-ok').addEventListener('click', () => {
                const sel = [...wrap.querySelectorAll('[data-m]:checked')].map((x) => m[Number(x.dataset.m)]);
                if (!sel.length) { toast('Elige al menos una manguera.', 'warning'); return; }
                fin(sel);
            });
            refrescar();
        });
    }

    // Llena los lados vacíos con los folios más bajos del inspector
    function llenarFolios({ silencioso = false } = {}) {
        if (!silencioso) leerLados();
        const flexTipo = actual.tipo === 'inicial' ? 'inicial' : 'flexograma';
        const usados = { f: new Set(lados.map((l) => l.flexograma).filter(Boolean)), d: new Set(lados.map((l) => l.distintivo).filter(Boolean)), p: new Set(lados.map((l) => l.precinto).filter(Boolean)) };
        const libres = { f: foliosInsp[flexTipo].filter((x) => !usados.f.has(x)), d: foliosInsp.distintivo.filter((x) => !usados.d.has(x)), p: foliosInsp.precinto.filter((x) => !usados.p.has(x)) };
        let n = 0;
        // Flexograma y distintivo: uno por lado (manguera). Precinto: uno por dispensario (los lados del mismo dispensario lo comparten), como en el SUDI anterior.
        const disp = (l) => `${String(l.dispensario ?? '').trim().toUpperCase()}|${String(l.serie ?? '').trim().toUpperCase()}`;
        const precDisp = {};
        lados.forEach((l) => { if (l.precinto !== '' && !precDisp[disp(l)]) precDisp[disp(l)] = l.precinto; });
        lados.forEach((l) => {
            if (l.flexograma === '' && libres.f.length) { l.flexograma = libres.f.shift(); n++; }
            if (l.distintivo === '' && libres.d.length) { l.distintivo = libres.d.shift(); n++; }
            if (l.precinto === '') {
                const k = disp(l);
                if (!precDisp[k] && libres.p.length) precDisp[k] = libres.p.shift();
                if (precDisp[k]) { l.precinto = precDisp[k]; n++; }
            }
        });
        if (silencioso) return n;
        if (n) ladosSinGuardar = true;
        pintarLados();
        toast(n ? `${n} folio(s) propuestos. Revísalos y da "Guardar lados".` : 'No hay folios libres del inspector para llenar.', n ? 'success' : 'warning');
        return n;
    }

    async function guardarLados() {
        leerLados();
        const malos = lados.map((l, n) => (!/^[A-Z0-9]{1,3}$/.test(l.lado || '') ? n + 1 : null)).filter(Boolean);
        if (malos.length) { toast(`Revisa el lado de las filas ${malos.join(', ')} (A, B, C…).`, 'error'); return; }
        const sinFlex = lados.map((l, n) => (!String(l.flexograma || '').trim() ? n + 1 : null)).filter(Boolean);
        if (sinFlex.length) { toast(`Falta el flexograma en las filas ${sinFlex.join(', ')}. No se puede avanzar sin flexograma${foliosInsp[actual.tipo === 'inicial' ? 'inicial' : 'flexograma']?.length ? '' : ' (el inspector no tiene flexogramas asignados: asígnaselos en Hologramas)'}.`, 'error'); return; }
        const btn = $('l-guardar');
        btn.disabled = true;
        // Respaldo de corridas por disp|lado por si el guardado de lados recrea los registros
        const clave = (x) => `${String(x.dispensario ?? '').trim()}|${String(x.lado || '').toUpperCase()}`;
        const respaldo = Object.fromEntries(lados.filter((l) => l.pruebas).map((l) => [clave(l), l.pruebas]));
        try {
            const items = lados.map(({ pruebas, id, ...resto }) => resto); // mismo payload que antes del SQL 0021
            const r = await DB.rpc('sudi_scfi_guardar_lados', { p_inspeccion: actual.id, p_items: items });
            if (Object.keys(respaldo).length) {
                const nuevos = await DB.listar('sudi_scfi_instrumentos', { filtros: { inspeccion_id: actual.id } });
                await Promise.all(nuevos.filter((x) => !x.pruebas && respaldo[clave(x)])
                    .map((x) => DB.rpc('sudi_scfi_guardar_pruebas', { p_instrumento: String(x.id), p_pruebas: respaldo[clave(x)] }).catch(() => null)));
            }
            lados = null;
            await recargarActual();
            pintarEtapas();
            await pintarLados();
            toast(`${r.lados} lado(s) guardados; ${r.hologramas} folio(s) marcados como usados.`);
        } catch (err) { toast(err.message, 'error'); } finally { if ($('l-guardar')) $('l-guardar').disabled = false; }
    }

    // ---- Bitácora ----
    function pintarBitacora() {
        const i = actual;
        const ro = !puedeCapturar(i) || i.cerrada ? 'disabled' : '';
        const caja = (k, v, c = 'text-white') => `<div class="bg-dark-900 border border-dark-700 rounded-lg px-4 py-2.5"><p class="text-[11px] text-gray-500">${k}</p><p class="text-lg font-bold ${c}">${v}</p></div>`;
        document.querySelector('[data-panel="bitacora"]').innerHTML = `
            <div class="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
                ${caja('Mangueras', fmtNum(i.mangueras_calc))}
                ${caja('Tiempo según la norma', `${fmtNum(i.tiempo_norma_min)} min`)}
                ${caja('Tiempo realizado', i.tiempo_total_min != null ? `${fmtNum(i.tiempo_total_min)} min` : i.min_realizado == null ? '—' : `${fmtNum(i.min_realizado)} min`)}
                ${caja('Diferencia', i.diferencia_min == null ? '—' : `${i.diferencia_min > 0 ? '+' : ''}${fmtNum(i.diferencia_min)} min`)}
                ${caja('Horario', i.calificacion || '—', i.calificacion === 'BIEN' ? 'text-emerald-400' : i.calificacion === 'MAL' ? 'text-red-400' : 'text-gray-400')}
            </div>
            <form id="bit-form" class="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><label class="${LB}">Hora de inicio</label><input id="b-inicio" type="time" ${ro} class="${IN}" value="${hhmm(i.hora_inicio)}"></div>
                <div><label class="${LB}">Hora final</label><div class="flex gap-1"><input id="b-fin" type="time" ${ro} class="${IN}" value="${hhmm(i.hora_fin)}">${ro ? '' : '<button type="button" id="b-ahora" class="px-2 rounded-lg text-xs font-semibold bg-dark-900 border border-dark-700 text-gray-300 hover:text-white" title="Poner la hora actual">Ahora</button>'}</div></div>
                <div class="flex items-end"><label class="flex items-center gap-2 text-sm text-gray-300 pb-2"><input id="b-fisico" type="checkbox" ${ro} ${i.dictamen_entregado ? 'checked' : ''} class="accent-yellow-500 w-4 h-4"> Dictamen entregado en físico</label></div>
                <div class="flex items-end"><label class="flex items-center gap-2 text-sm text-gray-300 pb-2"><input id="b-tarde" type="checkbox" ${ro} ${i.evidencia_fuera_tiempo || i.evidencias_tarde ? 'checked' : ''} class="accent-yellow-500 w-4 h-4"> Fotos/videos fuera de tiempo</label></div>
                <div class="col-span-2"><label class="${LB}">Cambios (quién modificó qué)</label><textarea id="b-cambios" rows="2" ${ro} class="${IN}" placeholder="Ej. ROBERTO MODIFICA C.P.">${esc(i.cambios || '')}</textarea></div>
                <div class="col-span-2"><label class="${LB}">Notas</label><textarea id="b-notas" rows="2" ${ro} class="${IN}">${esc(i.observaciones || '')}</textarea></div>
                <p id="b-aviso" class="col-span-2 md:col-span-4 text-xs"></p>
                <p class="col-span-2 md:col-span-4 text-[11px] text-gray-500">Ubicación: ${esc(i.estacion_municipio || '—')} · Tipo de revisión: ${TIPOS[i.tipo] || i.tipo} · Evidencias: ${fmtNum(i.evidencias)}${i.evidencias_tarde ? ` (${i.evidencias_tarde} subidas después del día siguiente)` : ''}</p>
                ${ro ? '' : `<div class="col-span-2 md:col-span-4 flex justify-end"><button type="submit" class="${BTNY}"><i class="ph ph-floppy-disk"></i> Guardar bitácora</button></div>`}
            </form>`;
        // Hora final: la anota el inspector (igual que en el SUDI anterior); solo se avisa si queda debajo del tiempo de la norma
        const norma = Number(i.tiempo_norma_min) || 0;
        const minBit = () => minutosEntre(actual.fecha_inspeccion, $('b-inicio').value, actual.fecha_termino || actual.fecha_inspeccion || hoyISO(), $('b-fin').value);
        const avisoNorma = () => {
            const m = minBit(), el = $('b-aviso');
            if (m == null || !norma) { el.textContent = ''; return; }
            const bajo = m >= 0 && m < norma;
            el.className = `col-span-2 md:col-span-4 text-xs ${bajo ? 'text-amber-400' : 'text-gray-500'}`;
            el.innerHTML = bajo ? `<i class="ph ph-warning"></i> Duración ${fmtNum(m)} min: queda ${fmtNum(norma - m)} min por debajo del tiempo de la norma (${fmtNum(norma)} min, 25 min por manguera). Verifica que la hora final sea la real.` : '';
        };
        ['b-inicio', 'b-fin'].forEach((id) => $(id).addEventListener('input', avisoNorma));
        avisoNorma();
        $('b-ahora')?.addEventListener('click', () => { $('b-fin').value = ahoraHHMM(); avisoNorma(); });
        $('bit-form').addEventListener('submit', (e) => {
            e.preventDefault();
            // Si no hay fecha de término, se toma la del día de la verificación (o hoy) para que el tiempo total y General queden completos
            const fTerm = actual.fecha_termino || ($('b-fin').value ? (actual.fecha_inspeccion || hoyISO()) : null);
            const m = minutosEntre(actual.fecha_inspeccion, $('b-inicio').value, fTerm, $('b-fin').value);
            if (m != null && m < 0) { toast('La hora final es anterior a la de inicio (revisa la fecha de término en General).', 'error'); return; }
            if (m != null && norma && m < norma) toast(`Aviso: la duración (${fmtNum(m)} min) queda debajo del tiempo de la norma (${fmtNum(norma)} min).`, 'warning');
            actualizar({
                hora_inicio: $('b-inicio').value || null, hora_fin: $('b-fin').value || null, fecha_termino: fTerm, tiempo_total_min: m,
                dictamen_entregado: $('b-fisico').checked, evidencia_fuera_tiempo: $('b-tarde').checked,
                cambios: $('b-cambios').value.trim() || null, observaciones: $('b-notas').value.trim() || null,
                estatus: actual.estatus === 'programada' && $('b-inicio').value ? 'en_proceso' : actual.estatus,
            }, 'Bitácora guardada.');
        });
    }

    // ---- Evidencias ----
    async function pintarEvidencias() {
        const panel = document.querySelector('[data-panel="evidencias"]');
        const puede = puedeCapturar(actual);
        panel.innerHTML = `
            ${puede ? `<label class="block border-2 border-dashed border-dark-600 rounded-xl p-6 text-center cursor-pointer hover:border-brand-yellow transition-colors mb-4">
                <i class="ph ph-upload-simple text-2xl text-gray-400"></i>
                <p class="text-sm text-gray-300 mt-1">Sube fotos y videos de la verificación</p>
                <p class="text-[11px] text-gray-500">Se guardan en SUDI (no en el teléfono ni en iCloud). Máx. 50 MB por archivo.</p>
                <input id="ev-input" type="file" multiple accept="image/*,video/*,application/pdf" class="hidden">
            </label>
            <p id="ev-progreso" class="text-xs text-brand-yellow mb-3"></p>` : ''}
            <div id="ev-lista" class="grid grid-cols-2 md:grid-cols-4 gap-3"><p class="text-sm text-gray-500 col-span-full"><i class="ph ph-spinner animate-spin"></i> Cargando...</p></div>`;
        $('ev-input')?.addEventListener('change', subirEvidencias);
        try {
            const ev = await DB.listar('sudi_scfi_evidencias', { filtros: { inspeccion_id: actual.id }, orden: 'created_at' });
            const urls = await Promise.all(ev.map((x) => DB.urlArchivo(x.ruta).catch(() => null)));
            $('ev-lista').innerHTML = ev.length ? ev.map((x, n) => `
                <div class="bg-dark-900 border border-dark-700 rounded-xl overflow-hidden">
                    <a href="${urls[n] || '#'}" target="_blank" rel="noopener" class="block aspect-video bg-dark-800 flex items-center justify-center">
                        ${x.tipo === 'foto' && urls[n] ? `<img src="${urls[n]}" alt="" class="w-full h-full object-cover">` : `<i class="ph ${x.tipo === 'video' ? 'ph-video' : 'ph-file'} text-3xl text-gray-400"></i>`}
                    </a>
                    <div class="px-3 py-2 flex items-center justify-between gap-2">
                        <p class="text-[11px] text-gray-400 truncate" title="${esc(x.nombre)}">${esc(x.nombre || x.tipo)}<br>${new Date(x.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</p>
                        ${DB.puedeEditar() || x.subido_por === yo() ? `<button type="button" data-ev-borrar="${x.id}" class="text-gray-500 hover:text-red-400"><i class="ph ph-trash"></i></button>` : ''}
                    </div>
                </div>`).join('') : '<p class="text-sm text-gray-500 col-span-full">Sin evidencias.</p>';
            $('ev-lista').querySelectorAll('[data-ev-borrar]').forEach((b) => b.addEventListener('click', () => App.confirmAction({
                title: 'Eliminar evidencia', message: '¿Eliminar este archivo de la verificación?', confirmLabel: 'Eliminar',
                onConfirm: async () => { try { await DB.eliminar('sudi_scfi_evidencias', b.dataset.evBorrar); await recargarActual(); pintarEvidencias(); pintarBitacora(); } catch (err) { toast(err.message, 'error'); } },
            })));
        } catch (err) { $('ev-lista').innerHTML = `<p class="text-sm text-red-400 col-span-full">${esc(err.message)}</p>`; }
    }

    async function subirEvidencias(e) {
        const archivos = [...e.target.files];
        if (!archivos.length) return;
        let ok = 0;
        for (const [n, f] of archivos.entries()) {
            $('ev-progreso').textContent = `Subiendo ${n + 1} de ${archivos.length}: ${f.name}...`;
            try {
                if (f.size > 50 * 1024 * 1024) throw new Error(`${f.name} pesa más de 50 MB.`);
                const ruta = await DB.subirArchivo(`scfi/inspecciones/${actual.id}`, f);
                await DB.crear('sudi_scfi_evidencias', {
                    inspeccion_id: actual.id, ruta, nombre: f.name, bytes: f.size,
                    tipo: f.type.startsWith('video') ? 'video' : f.type.startsWith('image') ? 'foto' : 'documento',
                });
                ok++;
            } catch (err) { toast(err.message, 'error'); }
        }
        $('ev-progreso').textContent = '';
        if (ok) toast(`${ok} archivo(s) subidos.`);
        await recargarActual();
        pintarEvidencias(); pintarBitacora();
    }

    // ---- Documentos ----
    // Carga JS/formatos-scfi.js solo cuando se necesita (misma carpeta que este archivo).
    const RUTA_FORMATOS = (document.currentScript?.src || '').replace(/inspecciones\.js(\?.*)?$/, 'formatos-scfi.js');
    function cargarFormatos() {
        if (window.SUDIFormatos) return Promise.resolve();
        return new Promise((ok, mal) => {
            const sc = document.createElement('script');
            sc.src = `${RUTA_FORMATOS || '../JS/formatos-scfi.js'}?v=${Date.now()}`;
            sc.onload = ok; sc.onerror = () => mal(new Error('No se encontró JS/formatos-scfi.js. Súbelo al repositorio.'));
            document.head.appendChild(sc);
        });
    }

    function pintarDocumentos() {
        const i = actual;
        const puede = puedeCapturar(i);
        document.querySelector('[data-panel="documentos"]').innerHTML = `
            <div class="space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-3 bg-dark-900 border border-brand-yellow/30 rounded-xl px-5 py-4">
                    <div class="flex items-center gap-3"><i class="ph ph-printer text-2xl text-brand-yellow"></i>
                        <div><p class="text-white font-semibold">Generar formatos</p><p class="text-xs text-gray-500">Se abren en otra pestaña listos para imprimir o guardar en PDF</p></div></div>
                    <div class="flex flex-wrap gap-2">
                        <button type="button" data-formato="solicitud" class="${BTN2}"><i class="ph ph-file-text"></i> Solicitud FT-01-01-2</button>
                        <button type="button" data-formato="dictamen" class="${BTNY}"><i class="ph ph-file-pdf"></i> Dictamen FT-01-03</button>
                    </div>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-3 bg-dark-900 border border-dark-700 rounded-xl px-5 py-4">
                    <div class="flex items-center gap-3"><i class="ph ph-envelope-simple text-2xl text-brand-yellow"></i>
                        <div><p class="text-white font-semibold">Enviar correo al cliente</p><p class="text-xs text-gray-500">${esc(i.cliente_correo || 'El cliente no tiene correo en el catálogo')}${i.correo_enviado_en ? ` · enviado ${new Date(i.correo_enviado_en).toLocaleDateString('es-MX')}` : ''}</p></div></div>
                    <button type="button" id="doc-correo" class="${BTN2}"><i class="ph ph-paper-plane-tilt"></i> Abrir correo</button>
                </div>
                <p class="text-[11px] text-gray-500">El correo se abre en tu programa de correo con los datos listos; adjunta el dictamen descargado con «Descargar PDF». SUDI registra la fecha de envío.</p>
            </div>`;
        const panel = document.querySelector('[data-panel="documentos"]');
        panel.querySelectorAll('[data-formato]').forEach((b) => b.addEventListener('click', () => {
            const w = window.open('', '_blank');
            if (!w) { toast('El navegador bloqueó la ventana. Permite ventanas emergentes para SUDI.', 'error'); return; }
            w.document.write('<p style="font-family:sans-serif;padding:20px">Generando documento...</p>');
            cargarFormatos().then(() => SUDIFormatos.abrir(b.dataset.formato, actual.id, w))
                .catch((err) => { w.close(); toast(err.message, 'error'); });
        }));
        $('doc-correo').addEventListener('click', async () => {
            const xs = await DB.listar('sudi_scfi_instrumentos', { filtros: { inspeccion_id: actual.id } }).catch(() => []);
            if (xs.some((x) => x.pruebas?.practica)) { toast('Verificación de PRÁCTICA (capacitación): su dictamen no tiene validez y no se envía al cliente.', 'error'); return; }
            const asunto = `Dictamen ${i.folio} · ${i.razon_social || ''}`;
            const cuerpo = `Buen día.\n\nLe compartimos el dictamen ${i.folio} de la verificación realizada el ${fmtFechaLarga(i.fecha_inspeccion)} a la estación ${i.permiso || ''} ${i.estacion_nombre || ''}.\n\nTipo: ${TIPOS[i.tipo] || i.tipo}\n\nQuedamos a sus órdenes.\nJOMAR Verificaciones`;
            window.location.href = `mailto:${encodeURIComponent(i.cliente_correo || '')}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
            if (puede) actualizar({ correo_enviado_en: new Date().toISOString() });
        });
    }

    // ---- Comentarios ----
    async function pintarComentarios() {
        const panel = document.querySelector('[data-panel="comentarios"]');
        panel.innerHTML = `
            <form id="com-form" class="flex gap-2 mb-4"><input id="com-texto" class="${IN}" placeholder="Escribe un comentario..."><button class="${BTNY}"><i class="ph ph-paper-plane-tilt"></i></button></form>
            <div id="com-lista" class="space-y-2"><p class="text-sm text-gray-500"><i class="ph ph-spinner animate-spin"></i></p></div>`;
        const pintar = async () => {
            const lista = await DB.comentarios.listar('sudi_scfi_inspecciones', actual.id).catch(() => []);
            $('com-lista').innerHTML = lista.length ? lista.map((c) => `
                <div class="bg-dark-900 border border-dark-700 rounded-lg px-4 py-2.5">
                    <p class="text-xs text-gray-500">${esc(c.autor?.nombre_completo || 'Usuario')} · ${new Date(c.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</p>
                    <p class="text-sm text-gray-200 whitespace-pre-wrap">${esc(c.texto)}</p>
                </div>`).join('') : '<p class="text-sm text-gray-500">Sin comentarios.</p>';
        };
        $('com-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const t = $('com-texto').value.trim(); if (!t) return;
            try { await DB.comentarios.crear('sudi_scfi_inspecciones', actual.id, t); $('com-texto').value = ''; pintar(); } catch (err) { toast(err.message, 'error'); }
        });
        pintar();
    }

    // ---------------------------------------------------------------
    // Consecutivos (solo administrador)
    // ---------------------------------------------------------------
    async function abrirConsecutivos() {
        const yy = String(new Date().getFullYear()).slice(2);
        const series = [`DI-CAL-${yy}`, `AF-${yy}`];
        $('cons-serie').innerHTML = series.map((s) => `<option>${s}</option>`).join('');
        const mostrar = async () => {
            const u = await DB.rpc('sudi_scfi_ultimo_consecutivo', { p_serie: $('cons-serie').value }).catch(() => null);
            $('cons-actual').textContent = `Último usado: ${u ?? '—'} → el siguiente folio será el ${(u || 0) + 1}.`;
            $('cons-ultimo').value = u ?? 0;
        };
        $('cons-serie').onchange = mostrar;
        await mostrar();
        App.openModal('modal-insp-consecutivo');
    }

    // ---------------------------------------------------------------
    // Eventos y arranque
    // ---------------------------------------------------------------
    function enlazar() {
        $('insp-grid').addEventListener('click', (e) => { const b = e.target.closest('[data-idx]'); if (b) abrirDetalle(filas[Number(b.dataset.idx)].id); });
        $('insp-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-estatus]'); if (!b) return; filtros.estatus = b.dataset.estatus; pagina = 1; cargar(); });
        $('insp-prev').addEventListener('click', () => { pagina -= 1; cargar(); });
        $('insp-next').addEventListener('click', () => { pagina += 1; cargar(); });
        $('f-inspector').addEventListener('change', (e) => { filtros.inspector = e.target.value; pagina = 1; cargar(); });
        $('f-desde').addEventListener('change', (e) => { filtros.desde = e.target.value; pagina = 1; cargar(); });
        $('f-hasta').addEventListener('change', (e) => { filtros.hasta = e.target.value; pagina = 1; cargar(); });
        let tB = null;
        $('inspecciones-search')?.addEventListener('input', (e) => { clearTimeout(tB); tB = setTimeout(() => { filtros.texto = e.target.value; pagina = 1; cargar(); }, 350); });

        $('btn-nueva-verificacion')?.addEventListener('click', abrirNueva);
        $('btn-consecutivos')?.addEventListener('click', abrirConsecutivos);
        $('nv-cliente-buscar').addEventListener('input', () => { nvCliente = null; clearTimeout(tCli); tCli = setTimeout(buscarCliente, 300); });
        $('nv-cliente-res').addEventListener('click', (e) => {
            const box = $('nv-cliente-res');
            const bc = e.target.closest('[data-cli]');
            const be = e.target.closest('[data-est]');
            if (bc) elegirCliente((box._cli || []).find((c) => String(c.id) === bc.dataset.cli));
            if (be) {
                const est = (box._est || []).find((x) => String(x.id) === be.dataset.est);
                const c = (box._duenos || []).find((x) => String(x.id) === String(est?.cliente_id));
                if (c) elegirCliente(c, est.id); else toast('Esa estación no está ligada a un cliente.', 'warning');
            }
        });
        ['nv-fecha', 'nv-zona', 'nv-af', 'nv-liberado'].forEach((id) => $(id).addEventListener('change', previewFolio));
        $('nv-form').addEventListener('submit', crearVerificacion);

        $('det-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab); });
        $('det-etapas').addEventListener('click', (e) => {
            const b = e.target.closest('[data-etapa]');
            if (b) {
                const k = b.dataset.etapa;
                if (k === 'etapa_visual') { abrirVisual(); return; }
                if (k === 'etapa_final') { abrirFinal(); return; }
                const cambios = { [k]: !actual[k] };
                if (actual.estatus === 'programada') cambios.estatus = 'en_proceso';
                actualizar(cambios);
                return;
            }
            if (e.target.closest('#det-cerrar')) {
                DB.listar('sudi_scfi_instrumentos', { filtros: { inspeccion_id: actual.id } }).then((xs) => {
                    if (xs.some((x) => x.pruebas?.practica)) { toast('Esta verificación tiene corridas de PRÁCTICA (capacitación): no se puede cerrar. Captura las corridas reales o usa otra verificación.', 'error'); return; }
                    if (!actual.hora_inicio) { toast('Captura la hora de inicio en Bitácora antes de cerrar.', 'error'); tab('bitacora'); return; }
                    const auto = horaFinAuto();   // si no hay hora final, se pone la hora real del cierre
                    const hFin = auto.hora_fin || hhmm(actual.hora_fin);
                    const norma = Number(actual.tiempo_norma_min) || 0;
                    const dur = auto.hora_fin ? auto.tiempo_total_min : (actual.tiempo_total_min ?? minutosEntre(actual.fecha_inspeccion, hhmm(actual.hora_inicio), actual.fecha_termino || actual.fecha_inspeccion, hhmm(actual.hora_fin)));
                    const bajo = dur != null && norma && dur < norma ? ` AVISO: la duración (${fmtNum(dur)} min) queda debajo del tiempo de la norma (${fmtNum(norma)} min).` : '';
                App.confirmAction({
                    title: 'Cerrar verificación', danger: false, confirmLabel: 'Cerrar',
                    message: `Se cerrará ${actual.folio} con hora final ${hFin}${auto.hora_fin ? ' (hora actual)' : ''}.${bajo} Ya no se podrán cambiar lados ni bitácora sin que un gerente la reabra. ¿Continuar?`,
                    onConfirm: () => actualizar({ cerrada: true, etapa_final: true, ...auto }, auto.hora_fin ? `Verificación cerrada. Hora de término: ${auto.hora_fin}.` : 'Verificación cerrada.'),
                });
                }).catch((err) => toast(err.message, 'error'));
            }
            if (e.target.closest('#det-reabrir')) actualizar({ cerrada: false, estatus: 'en_proceso' }, 'Verificación reabierta.');
            if (e.target.closest('#det-eliminar')) {
                const folio = actual.folio;
                App.confirmAction({
                    title: 'Eliminar verificación', confirmLabel: 'Eliminar',
                    message: `Se eliminará ${folio} por completo: lados, corridas y evidencias. Los flexogramas, distintivos y precintos regresan al inspector y el folio queda libre para usarse en otra verificación. No se puede deshacer. ¿Continuar?`,
                    onConfirm: async () => {
                        try {
                            const r = await DB.rpc('sudi_scfi_eliminar_inspeccion', { p_id: actual.id, p_motivo: null });
                            const rutas = (r?.rutas || []).filter(Boolean);
                            if (rutas.length) await DB.sb.storage.from('sudi-archivos').remove(rutas).catch(() => null);
                            App.closeModal('modal-insp-detalle');
                            toast(`Verificación ${folio} eliminada. El folio quedó libre.`);
                            await cargar();
                        } catch (err) { toast(err.message, 'error'); }
                    },
                });
            }
        });
        $('cons-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await DB.rpc('sudi_scfi_ajustar_consecutivo', { p_serie: $('cons-serie').value, p_ultimo: Number($('cons-ultimo').value) });
                toast('Consecutivo actualizado.');
                App.closeModal('modal-insp-consecutivo');
            } catch (err) { toast(err.message, 'error'); }
        });
    }

    montar();
    enlazar();
    (async () => {
        try { DB = await App.db(); } catch (err) { $('insp-grid').innerHTML = `<p class="text-red-400">${esc(err.message)}</p>`; return; }
        if (!DB.puedeEditar()) $('btn-nueva-verificacion')?.classList.add('hidden');
        if (!DB.esAdmin()) $('btn-consecutivos')?.classList.add('hidden');
        const usuarios = await DB.listar('sudi_usuarios', { select: 'id, nombre_completo, es_inspector, firma_verificador', filtros: { activo: true }, orden: 'nombre_completo' })
            .catch(() => DB.listar('sudi_usuarios', { select: 'id, nombre_completo, es_inspector', filtros: { activo: true }, orden: 'nombre_completo' }).catch(() => []));
        inspectores = usuarios.some((u) => u.es_inspector) ? usuarios.filter((u) => u.es_inspector) : usuarios;
        verificadores = usuarios.filter((u) => u.firma_verificador);
        if (!verificadores.length) {
            verificadores = inspectores;
            if (DB.esAdmin()) toast('Aún no hay verificadores marcados con firma; por ahora se muestran todos los inspectores.', 'warning');
        }
        equipos = await DB.listar('sudi_scfi_equipos', { filtros: { activo: true }, orden: 'nombre' }).catch(() => []);
        $('f-inspector').innerHTML = '<option value="">Todos los inspectores</option>' + inspectores.map((u) => `<option value="${u.id}">${esc(u.nombre_completo)}</option>`).join('');
        await cargar();
        // Abrir directo: inspecciones.html?folio=DI-CAL-26-03-701
        const folio = new URLSearchParams(location.search).get('folio');
        if (folio) {
            const { data } = await DB.sb.from('sudi_scfi_inspecciones').select('id').eq('folio', folio).maybeSingle();
            if (data) abrirDetalle(data.id);
        }
        let t = null;
        DB.sb.channel('sudi-scfi-insp').on('postgres_changes', { event: '*', schema: 'public', table: 'sudi_scfi_inspecciones' }, () => { clearTimeout(t); t = setTimeout(cargar, 1500); }).subscribe();
    })();
})();
