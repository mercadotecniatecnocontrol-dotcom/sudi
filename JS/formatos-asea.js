/**
 * formatos-asea.js — Formatos imprimibles (PDF) de una inspección ASEA (NOM-005-ASEA-2016),
 * iguales a los del SUDI anterior:
 *   · plan            Plan de inspección            FT-01-01 Rev. 1
 *   · solicitud       Solicitud de servicios         FT-01-01 Rev. 1
 *   · checklist       Lista de inspección (checklist de requerimientos)
 *   · dictamen / acta / lista: el código depende de la etapa (ver FT, abajo)
 *   · completa        Verificación completa (todos los requerimientos con resultado)
 *   · incumplimientos Verificación: solo los requerimientos que NO cumplen
 * Se abre en una pestaña nueva lista para "Descargar PDF" o imprimir.
 * Lee: sudi_asea_ordenes, estaciones_servicio, sudi_asea_estaciones (ficha), clientes_catalogo,
 *      sudi_estacion_tanques, sudi_usuarios, sudi_asea_gerentes, sudi_asea_requerimientos.
 * Uso: SUDIFormatosASEA.abrir('dictamen', ordenId)
 */
(() => {
    'use strict';
    const LOGO_JOMAR = `${location.origin}/img/JOMARLOGO.png`;
    const ACRED = '23UIC070';
    const APROB = 'UN05-127/24';
    const UI = 'Jomar Verificaciones S. de R.L. de C.V.';
    const UI_DOM = 'Ave. Fuerza Aerea Mexicana 7030 Int B2, Col. Tabalaopa, C.P. 31376, Chihuahua, Chihuahua México';
    const UI_DOM_CORTO = 'Ave. Fuerza Aerea Mexicana 7030 Int B2, Col. Tabalaopa, C.P. 31376, Chihuahua, Chihuahua';
    const UI_TEL = '614 417 0152';
    const UI_MAIL = 'contacto@jomarverifica.com.mx, i.ruiz@jomarverifica.com.mx';
    const UI_VIG = 'Vigencia de aprobación del 23 de mayo de 2024 a 23 de mayo de 2027';
    const NORMA = 'NORMA Oficial Mexicana NOM-005-ASEA-2016, Diseño, construcción, operación y mantenimiento de Estaciones de Servicio para almacenamiento y expendio de diésel y gasolinas';
    const OLD_SUDI = 'https://sudi.jomarverifica.com.mx/';
    const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const ETAPA = { OP: 'Operación y mantenimiento', D: 'Diseño', C: 'Construcción' };
    // Códigos de formato por etapa (Calidad, dic-2026). La orden de servicio y el plan son FT-01-01 Rev. 1 en todas.
    const FT_ORDEN = 'FT-01-01 Rev. 1';
    const FT = {
        D: { lista: 'FT-01-02 Rev. 0', acta: 'FT-01-03 Rev. 0', dictamen: 'FT-01-04 Rev. 0' },
        C: { lista: 'FT-01-05 Rev. 0', acta: 'FT-01-06 Rev. 0', dictamen: 'FT-01-07 Rev. 0' },
        OP: { lista: 'FT-02-02 Rev. 1', acta: 'FT-02-03 Rev. 0', dictamen: 'FT-02-04 Rev. 0' },
    };
    const ft = (t, doc) => (FT[t] || FT.OP)[doc];
    const ETAPA_MAY = { OP: 'OPERACIÓN Y MANTENIMIENTO', D: 'DISEÑO', C: 'CONSTRUCCIÓN' };
    const CAPITULOS = { OP: 'los capítulos 7 y 8', D: 'el capítulo 5', C: 'el capítulo 6' };
    const PROC = {
        OP: 'PT-02 PROCEDIMIENTO DE INSPECCIÓN DE ESTACIONES DE SERVICIO PARA ALMACENAMIENTO Y EXPENDIO DE DIESEL Y GASOLINAS RESPECTO AL MANTENIMIENTO Y OPERACIÓN',
        D: 'PT-02 PROCEDIMIENTO DE INSPECCIÓN DE ESTACIONES DE SERVICIO PARA ALMACENAMIENTO Y EXPENDIO DE DIESEL Y GASOLINAS RESPECTO AL DISEÑO',
        C: 'PT-02 PROCEDIMIENTO DE INSPECCIÓN DE ESTACIONES DE SERVICIO PARA ALMACENAMIENTO Y EXPENDIO DE DIESEL Y GASOLINAS RESPECTO A LA CONSTRUCCIÓN',
    };

    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const pad = (n) => String(n).padStart(2, '0');
    const T = (v) => String(v ?? '').trim();
    const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
    const fmtN = (n) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2)));

    // ---------------- Fechas (hora local) ----------------
    const fechaDe = (v) => { if (!v) return null; const s = String(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s); };
    const ymd = (v) => { const d = fechaDe(v); return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : ''; };
    const dmy = (v) => { const d = fechaDe(v); return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : ''; };
    const dmyCorto = (v) => { const d = fechaDe(v); return d ? `${d.getDate()}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : ''; };
    const larga = (v) => { const d = fechaDe(v); return d ? `${pad(d.getDate())} de ${MESES[d.getMonth()]} del ${d.getFullYear()}` : ''; };
    const hms = (v) => { const d = fechaDe(v); return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}:00` : ''; };
    const hm = (v) => { const d = fechaDe(v); return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ''; };
    const masUnAnio = (v) => { const d = fechaDe(v); if (!d) return null; const r = new Date(d); r.setFullYear(r.getFullYear() + 1); return r; };

    // ---------------- Datos ----------------
    async function uno(DB, tabla, campo, valor, cols = '*') {
        if (valor === null || valor === undefined || valor === '') return null;
        const { data, error } = await DB.sb.from(tabla).select(cols).eq(campo, valor).limit(1);
        if (error) throw new Error(DB.mensajeError(error));
        return data?.[0] || null;
    }
    async function datos(DB, id) {
        const o = await uno(DB, 'sudi_asea_ordenes', 'id', id);
        if (!o) throw new Error('No se encontró la orden.');
        const [est, asea, ver, ger] = await Promise.all([
            uno(DB, 'estaciones_servicio', 'id', o.estacion_id),
            uno(DB, 'sudi_asea_estaciones', 'estacion_id', String(o.estacion_id ?? '')),
            uno(DB, 'sudi_usuarios', 'id', o.verificador_id),
            uno(DB, 'sudi_asea_gerentes', 'id', o.gerente_id),
        ]);
        const cli = await uno(DB, 'clientes_catalogo', 'id', o.cliente_id || est?.cliente_id);
        let tanques = [];
        if (o.estacion_id) {
            const r = await DB.sb.from('sudi_estacion_tanques').select('*').eq('estacion_id', o.estacion_id).order('numero');
            tanques = r.data || [];
        }
        const r2 = await DB.sb.from('sudi_asea_requerimientos').select('*').eq('tipo', o.tipo_verificacion || 'OP').eq('activo', true).order('orden');
        const reqs = r2.data || [];
        const f = asea?.ficha || {};
        const verNombre = ver?.nombre_completo || o.datos_anterior?.verificador_nombre || '';
        // Croquis: el archivo vive en el bucket privado sudi-archivos; se firma una URL temporal para el documento.
        let croquisUrl = '';
        if (f.serv_sketch_storage) { try { croquisUrl = await DB.urlArchivo(f.serv_sketch_storage, 3600 * 6); } catch (_) { croquisUrl = ''; } }
        return { o, est: est || {}, asea: asea || {}, f, cli: cli || {}, tanques, reqs, ver: ver || {}, verNombre, ger: ger || {}, croquisUrl };
    }

    // ---------------- Textos derivados ----------------
    const razon = (d) => T(d.cli.razon_social) || T(d.est.razon_social);
    const domEstacion = (d) => T(d.f.serv_address_cre) || [T(d.est.direccion) || T(d.f.serv_street), T(d.est.colonia), T(d.est.municipio), T(d.est.estado), d.est.codigo_postal ? `C. P. ${d.est.codigo_postal}` : ''].filter(Boolean).join(', ');
    const domFiscal = (d) => T(d.cli.direccion_fiscal) || [T(d.f.serv_street), T(d.f.serv_cologne), d.f.serv_cp ? `CP ${d.f.serv_cp}` : '', T(d.f.serv_town_id) ? `Municipio de ${T(d.f.serv_town_id)}` : '', T(d.f.serv_stat_id)].filter(Boolean).join(', ');
    const tel = (d) => T(d.f.serv_manager_phone) || T(d.cli.telefono);
    const mail = (d) => T(d.f.serv_manager_mail) || T(d.cli.correo);
    const permiso = (d) => T(d.est.permiso) || T(d.f.serv_pl);
    const noEs = (d) => [T(d.est.numero_estacion), permiso(d)].filter(Boolean).join('/');
    const solicitante = (d) => T(d.f.serv_manager) || T(d.cli.representante);
    const solicitanteId = (d) => T(d.f.serv_manager_id);
    const cargoSol = (d) => T(d.f.serv_manager_job) || 'Representante Legal';
    const nomEst = (d) => T(d.est.nombre_comercial) || T(d.est.nombre) || razon(d);
    const tipoEst = (d) => T(d.asea.tipo) || T(d.f.serv_type);
    const tipoV = (d) => d.o.tipo_verificacion || 'OP';
    const emision = (d) => d.o.fecha_emision || ymd(d.o.fecha_fin) || ymd(d.o.fecha_inicio);
    const gerente = (d) => T(d.ger.nombre) || T(d.o.gerente_nombre);
    const visitas = (d) => {
        const v = [];
        if (d.o.fecha_inicio) v.push({ fecha: d.o.fecha_inicio, ini: hms(d.o.fecha_inicio), fin: hms(d.o.fecha_fin) });
        const extra = d.o.configuracion?.visitas || (d.o.configuracion?.rows || []).map((r) => ({ fecha: r.visit_date_start, ini: r.veri_hour_start, fin: r.veri_hour_end }));
        extra.forEach((r) => { if (r.fecha) v.push({ fecha: r.fecha, ini: T(r.ini).slice(0, 8), fin: T(r.fin).slice(0, 8) }); });
        return v;
    };
    const docs = (d) => (Array.isArray(d.o.documentos) ? d.o.documentos : []).filter((x) => T(x.doc_name));
    const testigos = (d) => {
        const t = d.o.testigos || {};
        const lista = [1, 2].map((n) => ({
            nombre: T(t[`veri_witness${n}_name`]), tipo: T(t[`veri_witness${n}_id_type`]), inst: T(t[`veri_witness${n}_institution`]),
            clave: T(t[`veri_witness${n}_clave`]), dom: T(t[`veri_witness${n}_address`]),
        })).filter((x) => x.nombre);
        return { designa: /^s/i.test(T(t.veri_witness)) && lista.length > 0, lista };
    };
    const resultado = (d, req) => {
        const r = d.o.checklist?.[req.id];
        return { r: r?.r || 'si', obs: T(r?.obs) };
    };

    function textoTanques(d) {
        const tq = d.tanques;
        const prods = [...new Set((d.asea.dispensarios || []).map((x) => T(x.disp_petro_id)).filter(Boolean).flatMap((p) => p.split('/').map((s) => s.trim())))];
        const total = tq.reduce((a, t) => a + num(t.capacidad_litros), 0);
        const det = tq.map((t, i) => {
            const x = t.datos || {};
            const c1 = T(x.tank_container_1) || T(t.material).split('-')[0]?.trim() || '';
            const c2 = T(x.tank_container_2) || T(t.material).split('-')[1]?.trim() || '';
            const doble = t.tipo_pared === 'Doble' || Boolean(c2);
            const comp = /^s/i.test(T(x.tank_shared)) ? 'cuenta' : 'no cuenta';
            return `Tanque ${t.numero || i + 1}: ${T(x.tank_type) || 'Subterráneo(s)'} ${doble ? 'doble pared' : 'pared sencilla'} siendo el contenedor primario de ${c1 || '—'}${doble ? ` y el contenedor secundario de ${c2 || '—'}` : ''} de la marca ${T(x.tank_brand).toUpperCase() || '—'} ${comp} con compartimentos. Almacena ${fmtN(num(t.capacidad_litros))} para ${T(t.producto) || '—'}`;
        }).join(', ');
        return `La Estación de Servicio para almacenamiento y expendio de los siguientes petrolíferos ${esc(prods.join('/ ') || '—')}, tipo ${esc(tipoEst(d) || '—')}, cuenta con una capacidad total de almacenamiento ${fmtN(total)} litros distribuidos en ${tq.length} tanques de almacenamiento de la siguiente manera: ${esc(det)}, .`;
    }
    function textoInstalacion(d) {
        const f = d.f;
        const n = (k) => T(f[k]) || '0';
        const disp = d.asea.dispensarios || [];
        const porProd = {};
        disp.forEach((x) => { const p = T(x.disp_petro_id) || 'sin producto'; porProd[p] = (porProd[p] || 0) + 1; });
        const reparto = Object.entries(porProd).map(([p, c]) => `${c} son para el despacho de ${p}`).join(', ');
        const modulos = T(d.asea.total_dispensarios ?? '') || String(disp.length || 0);
        const sat = T(d.asea.total_satelites ?? '') || '0';
        return `La Estación de servicio considera ${esc(n('serv_pool_observation'))} pozos de observación, ${esc(n('serv_pool_monitoring'))} pozos de monitoreo, ${esc(n('serv_roofing'))} techumbre(s) perimetral(es), soportada(s) por ${esc(n('serv_column'))} columnas de ${esc(T(f.serv_column_material) || '—')}, ${esc(modulos)} módulos despachadores y ${esc(sat)} modulo(s) satelite(s) de diesel, de los cuales ${esc(reparto)}, , ${esc(n('serv_dirty_rooms'))} cuarto de sucios, ${esc(n('serv_machine_rooms'))} cuarto de máquinas, ${esc(n('serv_electric_rooms'))} cuarto eléctrico, ${esc(n('serv_waste_storage'))} almacén de residuos peligrosos que se localiza en ${esc(T(f.serv_location_farm) || '—')}, se instaló ${esc(n('serv_fuel_traps'))} trampa(s) de combustible(s) la cual cuenta con ${esc(n('serv_fuel_traps_phases'))} fases, misma que se ubica en ${esc(T(f.serv_location_fuel) || '—')}, ${esc(n('serv_vent_tubes'))} tubos de venteo al lado ${esc(T(f.serv_vent_tubes_location) || '—')} de la instalación. ${/^s/i.test(T(f.serv_ad)) ? 'SI' : 'NO'} cuenta con un anuncio independiente.`;
    }

    // ---------------- Estilos y documento ----------------
    const CSS = `
        @page { size: letter; margin: 10mm 12mm; }
        * { box-sizing: border-box; }
        body { font-family: 'DejaVu Serif', Georgia, 'Times New Roman', serif; color: #111; margin: 0; font-size: 10px; }
        .page { width: 100%; min-height: 252mm; position: relative; padding-bottom: 16mm; page-break-after: always; }
        .page:last-child { page-break-after: auto; }
        table { border-collapse: collapse; width: 100%; }
        td, th { padding: 1.5px 3px; vertical-align: middle; }
        .b td, .b th { border: 1px solid #222; }
        .c { text-align: center; } .r { text-align: right; } .bold { font-weight: bold; } .rojo { color: #d00; }
        .gris-bg { background: #cfcfcf; } .tit { font-size: 16px; font-weight: bold; text-align: center; }
        h1, h2, h3 { margin: 0; text-align: center; }
        .just { text-align: justify; } .ital { font-style: italic; }
        .pie { position: absolute; bottom: 0; left: 0; right: 0; font-size: 11px; display: flex; justify-content: flex-end; }
        .pie.izq { justify-content: flex-start; }
        .nota { font-size: 8.5px; color: #777; border-top: 1px solid #999; padding-top: 4px; margin-top: 8px; }
        .firma { border-top: 1px solid #444; display: inline-block; min-width: 55%; padding-top: 2px; text-align: center; }
        .marco { border: 1px solid #222; padding: 8px 10px; margin: 10px 0; text-align: justify; line-height: 1.45; }
        .chk th, .chk td { border: 1px solid #222; font-size: 9px; }
        .chk .num { background: #cfcfcf; text-align: center; width: 9%; }
        .chk .sec td { background: #9e9e9e; color: #fff; font-size: 9px; }
        .aviso { background: #fff7d6; border: 1px solid #e5c100; padding: 6px 10px; margin-bottom: 8px; font-family: sans-serif; font-size: 11px; }
        @media print { .no-print { display: none !important; } }
        body.exportando { background: #fff; }
        body.exportando .no-print { display: none !important; }
        body.exportando .hoja { padding: 0; max-width: 216mm; }
        body.exportando .page { box-shadow: none; margin: 0; padding: 8mm 10mm 0; min-height: 277mm; }
        body.exportando .page .pie { left: 10mm; right: 10mm; bottom: 8mm; }
        .barra { position: sticky; top: 0; background: #0F111A; color: #fff; padding: 10px 14px; font-family: sans-serif; display: flex; gap: 10px; align-items: center; justify-content: space-between; z-index: 5; }
        .barra button { margin-left: 6px; background: #EAB308; border: 0; padding: 8px 16px; border-radius: 8px; font-weight: 700; cursor: pointer; }
        .hoja { max-width: 216mm; margin: 0 auto; background: #fff; padding: 6mm; }
        @media screen { body { background: #e5e7eb; } .page { background: #fff; margin-bottom: 8mm; padding: 8mm 10mm 20mm; box-shadow: 0 2px 8px rgba(0,0,0,.15); } .page .pie { left: 10mm; right: 10mm; bottom: 6mm; } }
    `;
    function documento(titulo, cuerpo, avisos = [], archivo = 'documento') {
        return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>${esc(titulo)}</title><style>${CSS}</style></head><body>
            <div class="barra no-print"><span>${esc(titulo)}</span><span><button id="btn-pdf" onclick="descargarPDF()">Descargar PDF</button><button onclick="window.print()" style="background:#32384e;color:#fff">Imprimir</button></span></div>
            <div class="hoja">${avisos.length ? `<div class="aviso no-print"><b>Revisa antes de imprimir:</b><br>${avisos.map(esc).join('<br>')}</div>` : ''}${cuerpo}</div>
            <script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"></script>
            <script>
                function descargarPDF() {
                    var b = document.getElementById('btn-pdf');
                    if (!window.html2pdf) { alert('No cargó el generador de PDF (revisa tu conexión). Usa Imprimir → Guardar como PDF.'); return; }
                    b.disabled = true; b.textContent = 'Generando...';
                    document.body.classList.add('exportando');
                    window.scrollTo(0, 0);
                    html2pdf().set({
                        margin: 0, filename: ${JSON.stringify(archivo + '.pdf')},
                        image: { type: 'jpeg', quality: 0.95 },
                        html2canvas: { scale: 2, useCORS: true, scrollY: 0 },
                        jsPDF: { unit: 'mm', format: 'letter', orientation: 'portrait' },
                        pagebreak: { mode: ['css', 'legacy'], avoid: 'tr' },
                    }).from(document.querySelector('.hoja')).save()
                        .catch(function (e) { alert('No se pudo generar el PDF: ' + e.message); })
                        .then(function () { document.body.classList.remove('exportando'); b.disabled = false; b.textContent = 'Descargar PDF'; });
                }
            </script>
        </body></html>`;
    }
    const encUI = () => `<h2 style="font-size:15px">Unidad de inspección en materia de estaciones de servicio</h2>
        <h3 style="font-size:13px">Acreditación Número<span class="rojo">${ACRED}</span></h3>
        <h3 style="font-size:13px">Aprobación Número<span class="rojo">${APROB}</span></h3>`;

    function avisosBase(d) {
        const a = [];
        if (!d.o.estacion_id || !d.est.id) a.push('La orden no tiene estación ligada.');
        if (!d.verNombre) a.push('Falta el verificador.');
        if (!d.o.fecha_inicio) a.push('Falta la fecha y hora de inicio de la inspección.');
        if (!solicitante(d)) a.push('Falta el representante de la estación (ficha ASEA de la estación).');
        return a;
    }

    // ---------------- Plan de inspección ----------------
    function plan(d) {
        const o = d.o, t = tipoV(d);
        const acts = [['Reunión de apertura', 'E.S y UI', '10 min'], ['Revisión de Instalaciones', 'Inspector', '80 min'], ['Aplicación de Lista de Inspección', 'Inspector', '80 min'], ['Elaboración de Acta y Cierre de documentación', 'Inspector', '30 min'], ['Reunión de cierre', 'Grupo', '10 min']];
        const etapas = ['Revision Documental', 'Revision En Sitio', 'Levantamiento De Nc (Cuando Aplique)', 'Revision De Nc (Cuando Aplique)', 'Emisión De Dictamen'];
        const cuerpo = `<div class="page">
            <div style="height:30mm"></div>
            ${encUI()}
            <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:4px">
                <h3 style="font-size:13px;flex:1">PLAN DE INSPECCIÓN NOM-005-ASEA-2016</h3>
                <div class="r" style="font-size:9.5px">No de Plan de inspección:${esc(o.folio)}<br>Fecha de Plan de inspección: ${esc(ymd(o.fecha_solicitud))}</div>
            </div>
            <table class="b" style="margin-top:6px">
                <tr><td colspan="4"><b>Razón social :</b> ${esc(razon(d))}</td></tr>
                <tr><td colspan="4"><b>Domicilio de la estación:</b> ${esc(domEstacion(d))}</td></tr>
                <tr><td style="width:20%"><b>Tel. :</b> ${esc(tel(d))}</td><td style="width:40%"><b>No de E.S / Permiso :</b><br>${esc(noEs(d))}</td><td colspan="2"><b>E-Mail :</b> ${esc(mail(d).toUpperCase())}</td></tr>
                <tr><td><b>Hora Inicio</b></td><td colspan="3"><b>${esc(hms(o.fecha_inicio))}</b></td></tr>
                <tr><td><b>Hora Fin</b></td><td colspan="3"><b>${esc(hms(o.fecha_fin))}</b></td></tr>
            </table>
            <p class="c bold" style="margin:8px 0">Por medio del presente, Plan de inspección de las estaciones de servicio:</p>
            <table class="b">
                <tr><td colspan="2"><b>Tipo de Inspección: ${esc(ETAPA[t])}</b></td></tr>
                <tr><td colspan="2">Inspección conforme a lo establecido en la <b>${esc(NORMA)}</b></td></tr>
                <tr><td colspan="2"><b>Procedimiento aplicable:</b> ${esc(PROC[t])}</td></tr>
                ${etapas.map((e, i) => `<tr>${i === 0 ? `<td rowspan="${etapas.length}" style="width:20%"><b>Etapa de la Norma a Evaluar</b></td>` : ''}<td>${e}</td></tr>`).join('')}
            </table>
            <table class="b" style="margin-top:12px">
                <tr><td rowspan="2" class="c bold" style="width:35%">Equipo de especialistas</td><td class="c">Nombre</td><td class="c">Función - Especialidad</td></tr>
                <tr><td class="c">${esc(d.verNombre)}</td><td class="c">Inspector</td></tr>
            </table>
            <table class="b" style="margin-top:12px">
                <tr><th style="width:6%">Num</th><th>Actividad</th><th style="width:18%">Especialista</th><th style="width:25%">Horas hombre a utilizar:</th></tr>
                ${acts.map((a, i) => `<tr><td class="c">${i + 1}</td><td class="c">${a[0]}</td><td class="c">${a[1]}</td><td class="c">${a[2]}</td></tr>`).join('')}
                <tr><td colspan="2" style="border:none"></td><td class="c">Total horas hombre</td><td class="c">210 min</td></tr>
            </table>
            <table class="b" style="margin-top:12px"><tr>
                <td class="c" style="width:50%;height:95px;vertical-align:top">Firma de Aceptación por el Solicitante.<div style="height:62px"></div><span class="firma">${esc(solicitante(d))}</span></td>
                <td class="c" style="vertical-align:top">Unidad de inspección acreditada.<div style="height:62px"></div><span class="firma">${esc(d.verNombre)}</span></td>
            </tr></table>
            <div class="pie izq">${FT_ORDEN}</div>
        </div>`;
        return documento(`Plan de inspección ${o.folio}`, cuerpo, avisosBase(d), `orden_de_servicio_${o.folio}`);
    }

    // ---------------- Solicitud ----------------
    const CONDICIONES = [
        'La fecha de inspección será programada por la Unidad de Inspección y el cliente.',
        'El cliente tiene la obligación de permitirle el <b>acceso</b> a las instalaciones de la estación de servicio al Técnico Inspector a fin de llevar a cabo la inspección.',
        'La Unidad de Inspección al finalizar el servicio emitirá un <b>dictamen de inspección</b>, conforme lo establece la <b>Ley de Infraestructura de la Calidad.</b>',
        'La Unidad de Inspección guardará absoluta confidencialidad de toda la información generada por los servicios de inspección. Si usted quiere conocer nuestra política de CONFIDENCIALIDAD puede solicitarla al correo electrónico de la unidad de inspección.',
        'La Unidad de Inspección divulgara información confidencial cuando está autorizada por compromisos contractuales y notificara al cliente acerca de la información proporcionada para su consentimiento, salvo que este prohibida por ley.',
        'Si se requiere alguna <b>corrección o adición</b> a este documento o sus complementos después de concluido y/o entregado, el usuario deberá ponerse en contacto con la Unidad de Inspección.',
        'Este documento si no cuenta con el <b>nombre y firma del técnico inspector acreditado y aprobado</b> no tendrá validez.',
        'La Unidad de Inspección cuenta con un <b>seguro de responsabilidad civil y profesional.</b>',
        'La Unidad de Inspección y todo su personal bajo ningún motivo podrá recibir ningún tipo de <b>gratificación o incentivo</b> así como realizar <b>servicios de reparación, mantenimiento ó venta de los elementos que se inspeccionan.</b>',
        'El cliente al aceptar el servicio autoriza a la Unidad de Inspección a compartir información confidencial a la autoridad normalizadora y/o entidad de acreditación, los resultados de la verificación realizada o alguna otra información que la entidad o autoridad requiera.',
        'El cliente se da por enterado de que la inspección pierde su validez si:',
        '<b>La información documental proporcionada por el cliente para evaluar el cumplimiento de la norma es falsa o alterada.</b>',
        '<b>Si la estación de servicio realiza modificaciones posteriores a la inspección en los puntos que se hayan evaluado.</b>',
        'El cliente se obliga a <b>pagar</b> al proveedor del servicio por los servicios de inspección realizados.',
        'El Recurso de <b>quejas, reclamaciones y apelaciones</b>, se atenderá conforme a lo establecido en el artículo 163° de la Ley de Infraestructura de la Calidad. La unidad de inspección cuenta con un procedimiento para la atención de quejas que será proporcionado en el momento que lo solicite el cliente.',
        'La unidad de Inspección declara que el trabajo a realizarse está dentro de la experiencia técnica y se tiene los recursos adecuados para cumplir con los requisitos según acreditación, aprobación y capacidad instalada.',
        'Se cuenta con los equipos y personal suficiente para dar el servicio.',
        'Los requisitos de los servicios están adecuadamente definidos entre el cliente y la unidad de inspección al firmar de aceptada esta solicitud.',
        'No existen condiciones especiales.',
        'Todas las condiciones del servicio están acordadas.',
        'La competencia del personal de la unidad de inspección es adecuada para dar el servicio.',
        'No existen requerimientos legales adicionales para este servicio.',
        'La Unidad de inspección identifica los requerimientos de seguridad antes de cada servicio, acatando los establecidos por cada centro de trabajo.',
    ];
    function solicitud(d) {
        const o = d.o, t = tipoV(d);
        const comp = o.comparte_documentos === true ? 'si' : o.comparte_documentos === false ? 'no' : (o.datos_anterior?.orden?.order_shared || '').toLowerCase().includes('algun') ? 'algunos' : '';
        const caja = (v) => `<span style="display:inline-block;width:38px;height:13px;border:1px solid #222;text-align:center;line-height:12px">${comp === v ? 'X' : ''}</span>`;
        const cuerpo = `<div class="page">
            <div style="height:22mm"></div>
            ${encUI().replace(/font-size:15px/, 'font-size:13px').replace(/font-size:13px">Acred/, 'font-size:11px">Acred').replace(/font-size:13px">Aprob/, 'font-size:11px">Aprob')}
            <div class="r" style="font-size:9px;margin-top:4px">No de solicitud de servicio: ${esc(o.folio)}<br>Fecha de solicitud de servicio: ${esc(ymd(o.fecha_solicitud))}</div>
            <p class="c bold" style="margin:2px 0 4px">Solicitud de Servicios de Inspección</p>
            <table class="b">
                <tr><td colspan="3"><b>RAZÓN SOCIAL:</b> ${esc(razon(d))}</td></tr>
                <tr><td colspan="3"><b>DOMICILIO FISCAL:</b> ${esc(domFiscal(d))}</td></tr>
                <tr><td colspan="3"><b>RFC:</b> ${esc(T(d.cli.rfc))}</td></tr>
                <tr><td colspan="3"><b>DOMICILIO DE LA ESTACIÓN:</b> ${esc(domEstacion(d))}</td></tr>
                <tr><td colspan="3"><b>NOMBRE DEL SOLICITANTE:</b> ${esc(solicitante(d).toUpperCase())}</td></tr>
                <tr><td style="width:20%"><b>TEL.: ${esc(tel(d))}</b></td><td style="width:40%"><b>No de E.S / Permiso:<br>${esc(noEs(d))}</b></td><td><b>E-MAIL: ${esc(mail(d).toUpperCase())}</b></td></tr>
            </table>
            <p class="c bold" style="margin:4px 0">Por medio del presente, solicito la inspección de las estaciones de servicio:</p>
            <table class="b">
                <tr><td><b>Tipo de Inspección:</b> ${esc(ETAPA[t])}</td></tr>
                <tr><td>Inspección conforme a lo establecido en la <b>${esc(NORMA)}</b></td></tr>
            </table>
            <div style="padding-left:14px;font-size:8.6px;margin-top:2px"><b><u>Condiciones contractuales y de servicio:</u></b>
                <ul style="margin:0;padding-left:18px">${CONDICIONES.map((c) => `<li>${c}</li>`).join('')}</ul></div>
            <table class="b" style="margin-top:6px"><tr>
                <td style="width:50%;vertical-align:top"><div class="c">Firma de Aceptación por el Solicitante</div>
                    <div style="font-size:9px">El cliente acepta compartir copias de los documentos con los que se hará la evaluación de la conformidad, así como permitir tomar fotografías de sus instalaciones, equipos y oficinas.</div>
                    <table style="width:auto;margin:3px 0"><tr><td>Si</td><td>${caja('si')}</td></tr><tr><td>No</td><td>${caja('no')}</td></tr><tr><td>Algunos</td><td>${caja('algunos')}</td></tr></table></td>
                <td class="c" style="vertical-align:top">${UI}</td></tr>
                <tr><td>Nombre: ${esc(solicitante(d).toUpperCase())}</td><td>Nombre: ${esc(d.verNombre.toUpperCase())}</td></tr>
            </table>
            <div class="pie izq">${FT_ORDEN}</div>
        </div>`;
        return documento(`Solicitud ${o.folio}`, cuerpo, avisosBase(d), `solicitud_servicio_${o.folio}`);
    }

    // ---------------- Dictamen técnico ----------------
    function dictamen(d) {
        const o = d.o, t = tipoV(d);
        const emi = emision(d);
        const vig = masUnAnio(emi);
        const vis = visitas(d);
        const fila = (i) => { const v = vis[i]; const g = '------------------------------'; return `<tr><td>${['1era', '2da', '3er'][i]} Visita</td><td>${v ? esc(larga(v.fecha)) : g}</td><td>${v ? esc(v.ini) : g}</td><td>${v ? esc(v.fin) : g}</td></tr>`; };
        const enc = (sub) => `<div style="height:24mm"></div>
            <h3 style="font-size:12px">Acreditada con No ${ACRED} ${sub}Aprobación No ${APROB}</h3>
            <h1 style="font-size:19px;margin-top:10px">DICTAMEN TÉCNICO DE ${ETAPA_MAY[t]}</h1>
            <p class="c" style="margin:0;font-size:8.5px">De conformidad al cumplimiento de la Norma Oficial Mexicana</p>
            <h3 style="font-size:14px">N0M-005-ASEA-2016</h3>
            <p class="c" style="margin:0;font-size:8.5px">Diseño, construcción, operación y mantenimiento de Estaciones de Servicio para almacenamiento y expendio de diésel y gasolinas.</p>
            <h3 style="font-size:14px">Número de Dictamen: ${esc(o.folio)}</h3>
            <h3 style="font-size:14px">Fecha de emisión: ${esc(dmy(emi))}</h3>
            <h3 style="font-size:14px">Con vigencia a: ${esc(dmy(vig))}</h3>
            <p class="c" style="margin:0 0 6px;font-size:8px">Emitido con base en los términos legales establecidos en la Ley de Infraestructura de la Calidad.</p>`;
        const kv = (k, v) => `<tr><td style="width:36%">${k}</td><td>${esc(v)}</td></tr>`;
        const nota = '<div class="nota">Nota: El presente Dictamen queda sin efecto, si después de emitido se incurre en una alteración o modificación del mismo sin autorización de la unidad de inspección y el cliente.</div>';
        const cumple = o.cumple !== false;
        const p1 = `<div class="page">${enc('')}
            <div class="gris-bg c bold" style="font-size:13px">Datos del solicitante</div>
            <table style="font-size:9.5px">${kv('Nombre o Razón social:', razon(d))}${kv('Domicilio:', domFiscal(d))}${kv('Teléfono:', tel(d))}${kv('Correo electrónico:', mail(d).toUpperCase())}${kv('Nombre del proyecto/instalación:', nomEst(d))}${kv('Ubicación del proyecto/instalación:', domEstacion(d))}${kv('Número de permiso CRE:', permiso(d))}</table>
            <div class="gris-bg c bold" style="font-size:13px;margin-top:12px">Datos de la unidad de Inspección</div>
            <table style="font-size:9.5px">${kv('Nombre o Razón social:', UI)}${kv('Domicilio y Lugar de Expedición:', UI_DOM)}${kv('Teléfono:', UI_TEL)}${kv('Correo electrónico:', UI_MAIL)}${kv('Número de registro de Aprobación:', APROB)}${kv('Vigencia de la Aprobación:', UI_VIG)}
                <tr><td>Norma Oficial Mexicana aprobada:</td><td>N0M-005-ASEA-2016, Diseño, construcción, operación<br>y mantenimiento de Estaciones de Servicio para almacenamiento,<br>y expendio de diésel y gasolinas.</td></tr></table>
            <div class="gris-bg c bold" style="font-size:13px">Resultado de la inspección</div>
            <table class="b" style="font-size:9.5px"><tr><td style="border:none"></td><td style="border:none">Fecha de inspección</td><td style="border:none">Hora de inicio</td><td style="border:none">Hora de fin</td></tr>${fila(0)}${fila(1)}${fila(2)}</table>
            <div style="position:absolute;bottom:14mm;left:0;right:0">${nota}</div>
            <div class="pie">${ft(tipoV(d), 'dictamen')} (Pág. 1 de Pág. 2)</div></div>`;
        const p2 = `<div class="page">${enc('Acreditación y ')}
            <div style="font-size:9.5px;line-height:1.35">Una vez realizada la Evaluación de la Conformidad, se hace constar que la instalación:<br>
                Nombre o Razón social: ${esc(razon(d))}<br>Domicilio: ${esc(domFiscal(d))}<br>Ubicación de proyecto/instalación: ${esc(domEstacion(d))}<br>Número de permiso CRE: ${esc(permiso(d))}
                <p class="c bold" style="margin:3px 0">${cumple ? 'Cumple' : 'No cumple'}</p>
                ${cumple ? 'Con la totalidad de los' : 'Con la totalidad de los'} requisitos y especificaciones establecidas en ${CAPITULOS[t]} concerniente a la etapa de ${ETAPA_MAY[t]} de la <b>${esc(NORMA)}</b>, publicada en el Diario Oficial de la Federación el 7 de noviembre de 2016.<br>
                <b>Alcance del servicio: Conforme a lo indicado en la solicitud de servicios, acta de inspección y lista de inspección.</b><br>
                El presente Dictamen Técnico queda sin efecto, si después de emitido existen modificaciones a la instalación evaluada.<br>
                Las evidencias documentales y fotográficas que soportan la inspección de la Evaluación de la Conformidad aplicables a esta instalación, se encuentran en el archivo de control de <b>${UI}</b></div>
            <div class="gris-bg c bold" style="margin-top:14px">${UI}</div>
            <table style="font-size:9.5px"><tr><td class="c bold">Inspector de la Unidad de Inspección</td><td class="c bold">Nombre y firma del Gerente Tecnico de la Unidad de Inspección</td></tr>
                <tr><td class="c" style="height:58px;vertical-align:bottom"><span class="firma" style="min-width:60%">${esc(d.verNombre.toUpperCase())}<br>${esc(T(d.ver.identificacion))}</span></td>
                    <td class="c" style="vertical-align:bottom"><span class="firma" style="min-width:60%">${esc(gerente(d))}<br>${esc(T(d.ger.identificacion))}</span></td></tr></table>
            <p style="font-size:9.5px;margin:12px 0 0">Declaro bajo protesta de decir verdad que los datos asentados en el presente Dictamen Técnico, son verdaderos y acepto la responsabilidad que pudiera derivarse de la veracidad de los mismos que, en su caso, procedan.</p>
            <div class="gris-bg c bold">Representante legal del Regulado</div>
            <div class="c" style="height:80px;display:flex;align-items:flex-end;justify-content:center"><span class="firma" style="min-width:30%">${esc(solicitante(d).toUpperCase())}<br>${esc(solicitanteId(d))}</span></div>
            ${nota}
            <div class="pie">${ft(tipoV(d), 'dictamen')} (Pág. 2 de Pág. 2)</div></div>`;
        const av = avisosBase(d);
        if (!o.fecha_emision) av.push('Falta la fecha de emisión (pestaña Configurar); se usó la fecha de fin.');
        if (o.cumple === null || o.cumple === undefined) av.push('La inspección no tiene resultado (Cumple / No cumple); se imprimió como Cumple.');
        return documento(`Dictamen ${o.folio}`, p1 + p2, av, `Dictamen_${o.folio}`);
    }

    // ---------------- Acta de inspección ----------------
    function acta(d) {
        const o = d.o, t = tipoV(d);
        const fecha = dmyCorto(o.fecha_inicio || o.fecha_solicitud);
        const enc = `<div style="height:14mm"></div><h3 style="font-size:13px">Acreditación No. ${ACRED} Aprobación No. ${APROB}</h3>
            <div class="r bold" style="font-size:11px;margin-right:8mm">${esc(o.folio)}<br>Fecha de Elaboración del Acta: <u>${esc(fecha)}</u></div>`;
        const tes = testigos(d);
        const sol = solicitante(d);
        const ver = d.verNombre.toUpperCase();
        const total = 4;
        const pie = (n) => `<div class="pie">${ft(t, 'acta')} (Pág. ${n} de Pág. ${total})</div>`;
        const p1 = `<div class="page">${enc}
            <h3 style="font-size:12.5px;margin-top:16px">ACTA DE INSPECCIÓN</h3>
            <h3 style="font-size:12.5px;margin:12px 0 8px">Etapa de ${esc(ETAPA[t])}</h3>
            <p class="just ital" style="font-size:9.6px">${UI}, Unidad de Inspección aprobada por la <b>Agencia Nacional de Seguridad Industrial y de Protección al Medio Ambiente del Sector Hidrocarburos</b> para realizar la evaluación de la conformidad de la Norma Oficial Mexicana NOM-005-ASEA-2016, Diseño, construcción, operación y mantenimiento de Estaciones de Servicio para almacenamiento y expendio de diésel y gasolinas, publicada en el Diario Oficial de la Federación el 7 de noviembre de 2016, en la etapa de ${ETAPA_MAY[t]}, en términos de las Disposiciones administrativas de carácter general que establecen los Lineamientos para la autorización, aprobación y evaluación del desempeño de terceros en materia de seguridad industrial, seguridad operativa y de protección al medio ambiente del Sector Hidrocarburos(Lineamientos de Terceros), con Número de Registro ${APROB} con domicilio en calle ${UI_DOM_CORTO} y en pleno conocimiento de lo dispuesto en los artículos 50, 64, 143, 58, 59, 159 de la Ley de Infraestructura de la Calidad; 88, 98 y 102 del Reglamento de la Ley Federal sobre Metrología y Normalización; 33 y 34 de los Lineamientos de Terceros, manifiesto bajo protesta de decir verdad lo siguiente:</p>
            <p class="just" style="font-size:9.6px;margin-top:12px">Siendo las ${esc(hm(o.fecha_inicio))} del día ${esc(larga(o.fecha_inicio))}, el(los) ${esc(ver)} me(nos) constituí(mos) en la instalación estación de servicio tipo ${esc(tipoEst(d))} de la empresa ${esc(razon(d))}, ubicada en ${esc(domEstacion(d))}, con número de permiso ${esc(permiso(d))} otorgado por la Comisión Reguladora de Energía, atendiendo la presente inspección el C.${esc(sol)}, quien se identifica con INE ${esc(solicitanteId(d))}, ostentando el cargo de ${esc(cargoSol(d))}, indicando que la empresa del Regulado cuenta con número telefónico ${esc(T(d.f.serv_manager_phone))}, extensión ${esc(T(d.f.serv_manager_phone_ext))} y el correo electrónico ${esc(mail(d))}, con domicilio en ${esc(domEstacion(d))}.</p>
            <p class="just" style="font-size:9.6px">En este mismo acto el(los) ${esc(ver)}, se identifican ante el C. ${esc(sol)} con las credenciales emitidas por la Unidad de Inspección ${UI}, mismas que se enlistan en la tabla siguiente:</p>
            <table class="b" style="margin-top:30px;font-size:9.5px"><tr class="gris-bg"><th>Nombre</th><th>Cargo</th><th>Numero de credencial JOMAR</th><th>Vigencia</th></tr>
                <tr><td>${esc(ver)}</td><td>${esc((T(d.ver.puesto) || 'Inspector').toUpperCase())}</td><td>${esc(T(d.ver.credencial_jomar))}</td><td>${esc(T(d.ver.vigencia_credencial))}</td></tr></table>
            ${pie(1)}</div>`;
        const tesTxt = tes.designa
            ? `a lo que el C.${esc(sol)}, SI designa a dos testigos de asistencia , ${tes.lista.map((x, i) => `${i === 0 ? 'recayendo la designación como primer testigo en el' : 'y como segundo testigo en el'} C.${esc(x.nombre)}, quien se identificó con ${/ine|oficial/i.test(x.tipo) ? 'INE' : esc(x.tipo)} expedida por ${esc(x.inst)} con folio ${esc(x.clave)}, en la cual consta una fotografía a color, la cual corresponde con los rasgos fisonómicos del testigo, documento del cual se hace constar que se tiene a la vista, mismo que se devuelve por así solicitarlo y no existir impedimento legal alguno para ello; manifestando el testigo tener su domicilio particular en ${esc(x.dom)}`).join(' ')}, a quienes hacemos saber el objeto de la presente diligencia. Las referidas identificaciones, se anexan a la presente en copia fotostática simple, tanto como de la persona que atiende la visita como de los testigos de asistencia.`
            : `a lo que el C.${esc(sol)}, NO designa testigos de asistencia, por lo que éstos son designados por los inspectores aprobados, sin que tal circunstancia invalide su contenido.`;
        const p2 = `<div class="page">${enc}
            <p class="just" style="font-size:9.6px;margin-top:10px">En el mismo acto, se solicita al C.${esc(sol)}, designe dos testigos de asistencia, mismos que deberán de estar presentes durante el desarrollo de la inspección, en caso de no realizarlo, éstos serán designados por los inspectores aprobados, sin que tal circunstancia invalide su contenido; ${tesTxt}</p>
            <p class="just" style="font-size:9.6px">Hecho lo anterior se procede a realizar el acto de "<span style="color:#7b3fa0">inspección documental y ocular</span>" respecto de la evaluación de la conformidad de la etapa de ${esc(ETAPA[t])} de la Norma Oficial Mexicana NOM-005-ASEA-2016, Diseño, construcción, operación y mantenimiento de Estaciones de Servicio para almacenamiento y expendio de diésel y gasolinas, publicada en el Diario Oficial de la Federación el 07 de noviembre de 2016, en razón de la <b>solicitud de servicio de inspección número</b> ${esc(o.folio)}, de fecha ${esc(dmyCorto(o.fecha_solicitud))}, emitida por la empresa ${UI}, cuyo resultado siempre y cuando sea satisfactorio quedará definido en el Dictamen Técnico ${esc(o.folio)}.</p>
            <h3 style="font-size:12.5px;margin:10px 0">INFORMACIÓN GENERAL DE LA INSTALACIÓN</h3>
            <p style="font-size:9.6px">Con base en la constatación "documental y ocular" realizada, obtuve la siguiente información:</p>
            <div class="marco">${textoTanques(d)}</div>
            <div class="marco" style="margin-top:24px">${textoInstalacion(d)}</div>
            ${pie(2)}</div>`;
        const croquis = d.croquisUrl || T(d.f.serv_sketch);
        const ds = docs(d);
        const p3 = `<div class="page">${enc}
            <p style="font-size:9.6px;margin:2px 0">De acuerdo a la inspección documental y ocular realizada, se reviso la siguiente información del proyecto:</p>
            <div class="gris-bg" style="display:inline-block;padding:1px 4px;font-size:9.6px">Anexar croquis de localización de la estación de servicio</div>
            <div style="margin:4px 0 6px 8px">${croquis ? `<img src="${esc(/^https?:/i.test(croquis) ? croquis : OLD_SUDI + croquis.replace(/^\/+/, ''))}" style="max-width:260px;max-height:200px;border:1px solid #999" crossorigin="anonymous" onerror="this.replaceWith(document.createTextNode('(Sin croquis disponible)'))">` : '<span style="color:#888">(Sin croquis capturado)</span>'}</div>
            <table class="b" style="font-size:9.3px"><tr class="gris-bg"><th style="width:9%">No.</th><th>Documento</th><th style="width:7%">Presenta. SI</th><th style="width:7%">Presenta. NO</th><th>Código</th><th style="width:14%">Fecha</th><th style="width:13%">Tipo de anexo.</th></tr>
                ${ds.length ? ds.map((x, i) => { const no = /^no$/i.test(T(x.presenta)); return `<tr><td>${i + 1}</td><td>${esc(T(x.doc_name).split(' - ')[0])}</td><td class="c">${no ? '' : '✓'}</td><td class="c">${no ? '✓' : ''}</td><td>${esc(x.doc_code)}</td><td>${esc(dmyCorto(x.doc_date))}</td><td>${esc(x.doc_type)}</td></tr>`; }).join('') : '<tr><td colspan="7" class="c" style="color:#888">Sin documentos capturados</td></tr>'}
            </table>
            <p class="just" style="font-size:9.6px">Una vez concluida la presente inspección y atendiendo a los resultados descritos en la lista de inspección parte integral de la presente acta, se hace constar que el(los) ${esc(ver)}, realizo(aron) la presente inspección en la cual el C. ${esc(sol)}, firma de conformidad con el contenido de la misma los que en ella intervinieron, levantándose para su constancia el presente acto en ${total} hojas útiles en el documento y una lista de inspección donde se marca el alcance de la visita evaluando cada punto correspondiente a la inspeccion, teniéndose por concluido el presente acto de inspección a las ${esc(hms(o.fecha_fin))} del día ${esc(ymd(o.fecha_fin))}, entregándose un ejemplar en original de la presente acta.</p>
            <table class="b" style="font-size:9.6px"><tr><td class="gris-bg c">${UI}</td></tr>
                <tr><td class="c" style="height:100px;vertical-align:bottom"><span class="firma" style="min-width:38%">${esc(ver)}<br>${esc(T(d.ver.identificacion))}</span></td></tr>
                <tr><td class="gris-bg c">Personal de ${esc(razon(d))}</td></tr></table>
            ${pie(3)}</div>`;
        const p4 = `<div class="page">${enc}
            <table class="b" style="font-size:9.6px"><tr><td colspan="2" class="c" style="height:100px;vertical-align:bottom"><span class="firma" style="min-width:38%">${esc(sol.toUpperCase())}<br>${esc(solicitanteId(d))}</span></td></tr>
                <tr><td colspan="2" class="gris-bg c">TESTIGOS</td></tr>
                <tr>${[0, 1].map((i) => `<td class="c" style="width:50%;height:66px;vertical-align:bottom"><span class="firma" style="min-width:76%">${esc(tes.lista[i]?.nombre || '')}<br>${esc(tes.lista[i]?.clave || '')}</span></td>`).join('')}</tr></table>
            ${pie(4)}</div>`;
        const av = avisosBase(d);
        if (!d.tanques.length) av.push('La estación no tiene tanques capturados (Clientes ASEA → Tanques).');
        if (!ds.length) av.push('No hay documentos capturados (pestaña Documentos).');
        return documento(`Acta ${o.folio}`, p1 + p2 + p3 + p4, av, `acta_verificacion_${o.folio}`);
    }

    // ---------------- Lista de inspección / verificación ----------------
    function lista(d, modo) {
        const o = d.o, t = tipoV(d);
        let reqs = d.reqs.map((q) => ({ q, ...resultado(d, q) }));
        if (modo === 'incumplimientos') reqs = reqs.filter((x) => x.r === 'no');
        const titulo = { checklist: 'LISTA DE INSPECCIÓN - EVALUACIÓN DE LA CONFORMIDAD', completa: 'VERIFICACIÓN COMPLETA - EVALUACIÓN DE LA CONFORMIDAD', incumplimientos: 'VERIFICACIÓN: INCUMPLIMIENTOS - EVALUACIÓN DE LA CONFORMIDAD' }[modo];
        let seccion = '';
        const filas = reqs.map((x) => {
            const sec = T(x.q.numeral).split('.').slice(0, 2).join('.');
            const cab = sec && sec !== seccion ? `<tr class="sec"><td colspan="6">${esc(sec)} Requerimientos</td></tr>` : '';
            seccion = sec || seccion;
            const m = (v) => (x.r === v ? '✓' : '');
            return `${cab}<tr><td class="num">${esc(x.q.numeral)}</td><td>${esc(x.q.texto)}</td><td class="c">${m('si')}</td><td class="c">${m('no')}</td><td class="c">${m('na')}</td><td style="white-space:pre-line">${esc(x.obs)}</td></tr>`;
        }).join('');
        const cont = { si: 0, no: 0, na: 0 };
        d.reqs.forEach((q) => { cont[resultado(d, q).r] += 1; });
        const resumen = modo === 'completa' ? `<table class="b" style="margin-top:8px;font-size:9.5px;width:60%"><tr class="gris-bg"><th>Requerimientos evaluados</th><th>Cumple</th><th>No cumple</th><th>No aplica</th></tr><tr><td class="c">${d.reqs.length}</td><td class="c">${cont.si}</td><td class="c">${cont.no}</td><td class="c">${cont.na}</td></tr></table>` : '';
        const cuerpo = `<div class="page" style="min-height:0">
            <div style="display:flex;justify-content:space-between;align-items:flex-start">
                <img src="${LOGO_JOMAR}" alt="JOMAR" style="height:34px">
                <div class="r bold" style="font-size:9.5px">Fecha de Inspección: ${esc(dmyCorto(o.fecha_inicio || o.fecha_solicitud))}<br>${esc(permiso(d))}</div>
            </div>
            <h3 style="font-size:11px;margin-top:4px">Acreditación No. ${ACRED} Aprobación No. ${APROB}</h3>
            <h2 style="font-size:15px;margin-top:12px">${titulo}<br>${ETAPA_MAY[t]}</h2>
            <p class="just" style="font-size:9.6px;margin-top:12px">De conformidad con lo dispuesto en el procedimiento de la evaluacion de la conformidad de la Norma Oficial Mexicana NOM-005-ASEA-2016, manifiesto bajo protesta de decir verdad que, en mi calidad de Unidad de Verificación aprobada por la Agencia Nacional de Seguridad Industrial y de Protección al Medio Ambiente del Sector Hidrocarburos, procedí a evaluar la conformidad de la etapa de ${esc(ETAPA[t])} de la instalación denominada ${esc(razon(d))}, con numero de permiso P.L. ${esc(permiso(d))} otorgado por la Comisión Nacional de Energía en lo relativo a ${CAPITULOS[t]}, obteniendo los siguientes resultados:</p>
            ${resumen}
            <table class="chk" style="margin-top:12px">
                <thead><tr class="gris-bg"><th rowspan="3" style="width:9%">Numeral</th><th rowspan="3">Requisitos de la NOM-005-ASEA-2016</th><th colspan="3">Criterio de aceptación o rechazo</th><th rowspan="3" style="width:28%">Referencia de la evidencia de soporte Observaciones</th></tr>
                    <tr class="gris-bg"><th colspan="3">Cumple</th></tr>
                    <tr class="gris-bg"><th style="width:6%">Si</th><th style="width:6%">No</th><th style="width:7%">No aplica</th></tr></thead>
                <tbody>${filas || '<tr><td colspan="6" class="c" style="color:#888">Sin requerimientos que mostrar.</td></tr>'}</tbody>
            </table>
            <table style="margin-top:28px;font-size:9.5px"><tr>
                <td class="c" style="height:70px;vertical-align:bottom;width:50%"><span class="firma">${esc(d.verNombre.toUpperCase())}<br>Inspector</span></td>
                <td class="c" style="vertical-align:bottom"><span class="firma">${esc(solicitante(d).toUpperCase())}<br>${esc(cargoSol(d))}</span></td></tr></table>
            <div style="text-align:right;font-size:11px;margin-top:10px">${ft(t, 'lista')}</div>
        </div>`;
        const av = avisosBase(d);
        if (!d.reqs.length) av.push('No hay catálogo de requerimientos para este tipo de inspección.');
        if (!o.checklist || !Object.keys(o.checklist).length) av.push('No se han marcado excepciones en el checklist: todos los requerimientos salen como "Sí cumple".');
        const archivo = { checklist: 'lista_de_verificacion_', completa: 'verificacion_completa_', incumplimientos: 'verificacion_incumplimientos_' }[modo] + o.folio;
        return documento(`${titulo} ${o.folio}`, cuerpo, av, archivo);
    }

    const GENERADORES = {
        plan, solicitud, dictamen, acta,
        checklist: (d) => lista(d, 'checklist'),
        completa: (d) => lista(d, 'completa'),
        incumplimientos: (d) => lista(d, 'incumplimientos'),
    };

    async function abrir(tipo, id, ventana = null) {
        const w = ventana || window.open('', '_blank');
        if (!w) { App.toast('El navegador bloqueó la ventana. Permite ventanas emergentes para SUDI.', 'error'); return; }
        w.document.write('<p style="font-family:sans-serif;padding:20px">Generando documento...</p>');
        try {
            const DB = await App.db();
            const d = await datos(DB, id);
            const gen = GENERADORES[tipo];
            if (!gen) throw new Error(`Formato desconocido: ${tipo}`);
            const html = gen(d);
            w.document.open(); w.document.write(html); w.document.close();
        } catch (err) {
            w.document.open(); w.document.write(`<p style="font-family:sans-serif;color:#b00;padding:20px">No se pudo generar: ${esc(err.message)}</p>`); w.document.close();
        }
    }

    window.SUDIFormatosASEA = { abrir, FORMATOS: Object.keys(GENERADORES) };
})();
