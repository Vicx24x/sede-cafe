/**
 * Datos de demostración para presentar Sede Café.
 *
 * Crea colaboradores de tres sucursales y unos 56 pedidos internos repartidos
 * en los últimos 7 días (hora de la Ciudad de México), con su detalle de
 * productos, la bitácora completa de cambios de estado y existencias
 * coherentes con lo surtido. Las fechas se calculan a partir del momento en
 * que se ejecuta, así que conviene correrlo el mismo día de la presentación.
 *
 * Uso, desde la carpeta del proyecto (toma la conexión del archivo .env):
 *   npm run demo:semana              borra la demo anterior y genera una nueva
 *   npm run demo:semana -- --borrar  borra solo los datos de demostración
 *
 * Los colaboradores de prueba tienen uid "demo-..." y correo @demo.sedecafe.local:
 * no pueden iniciar sesión y se borran con --borrar. Los pedidos y usuarios
 * reales no se tocan; los pedidos de prueba que atiende el almacén se
 * atribuyen al primer usuario con rol de almacén (tú) y a una auxiliar de prueba.
 */
import { and, asc, eq, inArray, like, notInArray, notLike, sql } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import {
  categories,
  orderAuditLogs,
  orderItems,
  orders,
  products,
  users,
} from '../src/db/schema.ts';
import { seedDbCatalog } from '../src/db/repository.ts';

// ---------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------

const TOTAL_PEDIDOS = 56;
const PREFIJO_UID = 'demo-';
const DOMINIO_CORREO = 'demo.sedecafe.local';
const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
// Ciudad de México: UTC-6 todo el año (no hay horario de verano desde 2022).
const DESFASE_CDMX = -6 * HORA;

type Estado = 'Pendiente' | 'En proceso' | 'Atendido' | 'Rechazado';
type Tipo = 'Barra' | 'Cocina' | 'Caja' | 'Salón';

interface Colaborador {
  slug: string;
  nombre: string;
  area: string;
  tipo: Tipo;
  peso: number;
}

const EMPLEADOS: Colaborador[] = [
  { slug: 'laura-mendoza', nombre: 'Laura Mendoza', area: 'Sucursal Centro · Barra', tipo: 'Barra', peso: 1.3 },
  { slug: 'jorge-ramirez', nombre: 'Jorge Ramírez', area: 'Sucursal Centro · Cocina', tipo: 'Cocina', peso: 0.8 },
  { slug: 'andrea-salinas', nombre: 'Andrea Salinas', area: 'Sucursal Centro · Caja', tipo: 'Caja', peso: 0.7 },
  { slug: 'miguel-torres', nombre: 'Miguel Ángel Torres', area: 'Sucursal Norte · Barra', tipo: 'Barra', peso: 1.2 },
  { slug: 'fernanda-cruz', nombre: 'Fernanda Cruz', area: 'Sucursal Norte · Cocina', tipo: 'Cocina', peso: 0.7 },
  { slug: 'diana-hernandez', nombre: 'Diana Hernández', area: 'Sucursal Sur · Barra', tipo: 'Barra', peso: 1.1 },
  { slug: 'ricardo-flores', nombre: 'Ricardo Flores', area: 'Sucursal Sur · Salón', tipo: 'Salón', peso: 0.6 },
  { slug: 'paola-jimenez', nombre: 'Paola Jiménez', area: 'Sucursal Sur · Caja', tipo: 'Caja', peso: 0.6 },
];

const AUXILIAR = { slug: 'daniela-ortiz', nombre: 'Daniela Ortiz', area: 'Almacén' };

// Qué pide cada área: probabilidad de que el producto aparezca y cantidades típicas.
const SURTIDO: Record<Tipo, { sku: string; p: number; cant: number[] }[]> = {
  Barra: [
    { sku: 'GRA-001', p: 0.8, cant: [2, 2, 3, 3, 4] },
    { sku: 'GRA-002', p: 0.3, cant: [1, 2] },
    { sku: 'GRA-003', p: 0.15, cant: [1] },
    { sku: 'LAC-001', p: 0.85, cant: [12, 12, 18, 24] },
    { sku: 'LAC-002', p: 0.5, cant: [6, 6, 12] },
    { sku: 'LAC-003', p: 0.3, cant: [2, 3, 4] },
    { sku: 'JAR-001', p: 0.25, cant: [1, 2] },
    { sku: 'JAR-002', p: 0.2, cant: [1, 2] },
    { sku: 'JAR-003', p: 0.12, cant: [1] },
    { sku: 'DES-002', p: 0.3, cant: [2, 3] },
  ],
  Cocina: [
    { sku: 'LAC-004', p: 0.7, cant: [1, 2, 3] },
    { sku: 'LAC-001', p: 0.45, cant: [6, 12] },
    { sku: 'LIM-001', p: 0.5, cant: [1, 2] },
    { sku: 'LIM-003', p: 0.5, cant: [1, 2] },
    { sku: 'DES-005', p: 0.25, cant: [2, 3] },
  ],
  Caja: [
    { sku: 'DES-001', p: 0.6, cant: [2, 3] },
    { sku: 'DES-002', p: 0.75, cant: [2, 3, 4] },
    { sku: 'DES-004', p: 0.35, cant: [1] },
    { sku: 'DES-005', p: 0.6, cant: [3, 4, 5] },
  ],
  Salón: [
    { sku: 'DES-005', p: 0.75, cant: [3, 4, 6] },
    { sku: 'DES-004', p: 0.4, cant: [1] },
    { sku: 'LIM-003', p: 0.65, cant: [1, 2] },
    { sku: 'LIM-001', p: 0.55, cant: [1, 2] },
  ],
};

// Existencias con las que termina la semana. Descafeinado, leche de avena,
// jarabe de avellana y tapas quedan en o bajo su mínimo para que el panel
// muestre alertas.
const EXISTENCIA_FINAL: Record<string, number> = {
  'GRA-001': 14,
  'GRA-002': 9,
  'GRA-003': 4,
  'LAC-001': 66,
  'LAC-002': 46,
  'LAC-003': 7,
  'LAC-004': 11,
  'JAR-001': 8,
  'JAR-002': 8,
  'JAR-003': 3,
  'DES-001': 27,
  'DES-002': 24,
  'DES-003': 18,
  'DES-004': 6,
  'DES-005': 42,
  'LIM-001': 7,
  'LIM-003': 15,
};

// Los mismos textos que usa la aplicación al cambiar de estado.
const MOTIVO = {
  registrado: 'Solicitud registrada y enviada al almacén',
  pendiente: 'Solicitud interna registrada y enviada al almacén',
  enProceso: 'Pedido recepcionado en almacén, preparando surtido',
  atendido: 'Surtido completo entregado al área solicitante',
  sinExistencia: 'Existencia insuficiente en almacén para atender la solicitud',
  duplicado: 'Solicitud duplicada o reemplazada por otro folio',
  cancelado: 'Cancelado a petición de la sucursal: lo resolvieron con compra local',
};

// ---------------------------------------------------------------------------
// Azar reproducible y manejo de horas locales
// ---------------------------------------------------------------------------

let semilla = Number(process.env.DEMO_SEED) || 20261210;
function azar(): number {
  semilla = (semilla + 0x6d2b79f5) | 0;
  let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const entre = (a: number, b: number) => a + azar() * (b - a);
const entero = (a: number, b: number) => Math.floor(entre(a, b + 1));
const alguno = <T>(lista: readonly T[]): T => lista[Math.floor(azar() * lista.length)];
const probable = (p: number) => azar() < p;

function local(t: number) {
  const x = new Date(t + DESFASE_CDMX);
  return {
    y: x.getUTCFullYear(),
    mo: x.getUTCMonth(),
    d: x.getUTCDate(),
    dow: x.getUTCDay(),
    min: x.getUTCHours() * 60 + x.getUTCMinutes(),
  };
}
function medianocheLocal(t: number): number {
  const l = local(t);
  return Date.UTC(l.y, l.mo, l.d) - DESFASE_CDMX;
}
const esNoche = (t: number) => {
  const m = local(t).min;
  return m >= 23 * 60 || m < 5 * 60 + 30;
};

// Almacén: lunes a sábado de 7:30 a 19:00 y domingo de 9:00 a 14:00.
function horario(dow: number): [number, number] {
  return dow === 0 ? [9 * 60, 14 * 60] : [7 * 60 + 30, 19 * 60];
}
function abierto(t: number): boolean {
  const l = local(t);
  const [a, c] = horario(l.dow);
  return l.min >= a && l.min < c;
}
function siguienteApertura(t: number): number {
  if (abierto(t)) return t;
  const base = medianocheLocal(t);
  for (let i = 0; i <= 2; i++) {
    const dia = base + i * DIA;
    const apertura = dia + horario(local(dia).dow)[0] * MIN;
    if (apertura > t) return apertura;
  }
  return t;
}
function ultimoCierre(t: number): number {
  const base = medianocheLocal(t);
  for (let i = 0; i <= 2; i++) {
    const dia = base - i * DIA;
    const cierre = dia + horario(local(dia).dow)[1] * MIN;
    if (cierre <= t) return cierre;
  }
  return t - DIA;
}

// Horas en que las sucursales suelen hacer pedidos (minutos del día, hora local).
const FRANJAS = [
  { desde: 6 * 60 + 30, hasta: 9 * 60 + 30, peso: 0.34 },
  { desde: 9 * 60 + 30, hasta: 12 * 60 + 30, peso: 0.16 },
  { desde: 12 * 60 + 30, hasta: 16 * 60, peso: 0.28 },
  { desde: 16 * 60, hasta: 19 * 60, peso: 0.13 },
  { desde: 19 * 60, hasta: 21 * 60 + 30, peso: 0.09 },
];
// Más pedidos en viernes y sábado, menos en domingo (domingo..sábado).
const PESO_DIA = [0.55, 1.15, 1.0, 1.0, 1.05, 1.25, 1.15];

function minutoDelDia(): number {
  let r = azar();
  for (const f of FRANJAS) {
    if (r < f.peso) return entre(f.desde, f.hasta);
    r -= f.peso;
  }
  return entre(FRANJAS[0].desde, FRANJAS[0].hasta);
}

function horaHistorica(desde: number, hasta: number): number {
  const primerDia = medianocheLocal(desde);
  const dias = Math.round((medianocheLocal(hasta) - primerDia) / DIA) + 1;
  for (let i = 0; i < 5000; i++) {
    const dia = primerDia + entero(0, dias - 1) * DIA;
    if (!probable(PESO_DIA[local(dia).dow] / 1.25)) continue;
    const t = dia + Math.round(minutoDelDia()) * MIN;
    if (t >= desde && t <= hasta) return t;
  }
  return entre(desde, hasta);
}

function horaReciente(desde: number, hasta: number): number {
  for (let i = 0; i < 500; i++) {
    const t = entre(desde, hasta);
    if (!esNoche(t)) return t;
  }
  return hasta;
}

// n horas repartidas a lo largo de la ventana (una por tramo) para que no se amontonen.
function repartir(desde: number, hasta: number, n: number): number[] {
  const tramo = (hasta - desde) / n;
  return Array.from({ length: n }, (_, i) =>
    horaReciente(desde + (i + 0.1) * tramo, desde + (i + 0.9) * tramo)
  );
}

// ---------------------------------------------------------------------------
// Plan de datos
// ---------------------------------------------------------------------------

interface ProductoCatalogo {
  id: number;
  sku: string;
  nombre: string;
  unidad: string;
  minimo: number;
}
interface Actor {
  uid: string;
  nombre: string;
  rol: 'empleado' | 'almacen';
}
interface Linea {
  productId: number | null;
  sku: string;
  nombre: string;
  unidad: string;
  cantidad: number;
}
interface Evento {
  de: string;
  a: Estado;
  actor: Actor;
  nota: string;
  descuento: boolean;
  t: number;
}
interface Pedido {
  folio: string;
  solicitante: Colaborador;
  creado: number;
  lineas: Linea[];
  observaciones: string;
  estado: Estado;
  motivo: string;
  eventos: Evento[];
  duplicadoDe?: Pedido;
}

const actorEmpleado = (c: Colaborador): Actor => ({
  uid: PREFIJO_UID + c.slug,
  nombre: c.nombre,
  rol: 'empleado',
});

function generarPlan(
  ahora: number,
  catalogo: Map<string, ProductoCatalogo>,
  responsable: Actor | null
) {
  const auxiliar: Actor = { uid: PREFIJO_UID + AUXILIAR.slug, nombre: AUXILIAR.nombre, rol: 'almacen' };

  // Turnos del almacén: Daniela abre casi todos los días e Isaac cubre las
  // tardes entre semana y las mañanas de martes y jueves.
  const quienAtiende = (t: number): Actor => {
    if (!responsable) return auxiliar;
    const l = local(t);
    if (l.dow === 0) return auxiliar;
    if (l.min < 13 * 60) return l.dow === 2 || l.dow === 4 ? responsable : auxiliar;
    return l.dow === 6 ? auxiliar : responsable;
  };

  const linea = (sku: string, cantidad: number): Linea | null => {
    const p = catalogo.get(sku);
    if (!p) return null;
    return { productId: p.id, sku: p.sku, nombre: p.nombre, unidad: p.unidad, cantidad };
  };
  const lineaLibre = (texto: string): Linea => ({
    productId: null,
    sku: 'SOLICITUD',
    nombre: texto,
    unidad: 'pz',
    cantidad: 1,
  });

  const armarLineas = (c: Colaborador): Linea[] => {
    const reglas = SURTIDO[c.tipo].filter((r) => catalogo.has(r.sku));
    let lineas = reglas
      .filter((r) => probable(r.p))
      .map((r) => linea(r.sku, alguno(r.cant)))
      .filter((l): l is Linea => l !== null);
    if (lineas.length === 0 && reglas.length > 0) {
      const r = [...reglas].sort((a, b) => b.p - a.p)[0];
      lineas = [linea(r.sku, alguno(r.cant))!];
    }
    // Quien pide vasos de 12 oz casi siempre pide sus tapas.
    const vasos = lineas.find((l) => l.sku === 'DES-002');
    if (vasos && probable(0.85)) {
      const tapas = linea('DES-003', vasos.cantidad);
      if (tapas) lineas.push(tapas);
    }
    while (lineas.length > 6) lineas.splice(entero(0, lineas.length - 1), 1);
    return lineas;
  };

  const observacionesPara = (c: Colaborador, t: number, lineas: Linea[]): string => {
    if (!probable(0.55)) return '';
    const { min, dow } = local(t);
    const tiene = (sku: string) => lineas.some((l) => l.sku === sku);
    const opciones: string[] = [];
    if (min < 11 * 60) opciones.push('Falta insumo en sucursal (urgente)');
    if (min >= 11 * 60 && min < 16 * 60) opciones.push('Para el turno de la tarde');
    if (min >= 17 * 60) opciones.push('Para apertura de mañana', 'Para apertura de mañana');
    if (min >= 9 * 60 && min < 12 * 60) opciones.push('Mandar con el repartidor del mediodía');
    if (tiene('LAC-002') && c.tipo === 'Barra') opciones.push('Se terminó la leche deslactosada en barra');
    if ((dow === 5 || dow === 6) && c.tipo !== 'Cocina')
      opciones.push('Fin de semana con más afluencia, por favor surtir completo');
    if (c.tipo === 'Cocina' && tiene('LIM-001')) opciones.push('Para la limpieza profunda de cocina');
    if (lineas.every((l) => l.sku.startsWith('DES-'))) opciones.push('Reposición semanal de desechables');
    return opciones.length > 0 ? alguno(opciones) : '';
  };

  const ultimosPorPersona = new Map<string, number[]>();
  const elegirSolicitante = (t: number): Colaborador => {
    const total = EMPLEADOS.reduce((s, c) => s + c.peso, 0);
    let elegido = EMPLEADOS[0];
    for (let intento = 0; intento < 25; intento++) {
      let r = azar() * total;
      elegido = EMPLEADOS.find((c) => (r -= c.peso) < 0) ?? EMPLEADOS[0];
      const previos = ultimosPorPersona.get(elegido.slug) ?? [];
      if (previos.every((x) => Math.abs(x - t) > 50 * MIN)) break;
    }
    ultimosPorPersona.set(elegido.slug, [...(ultimosPorPersona.get(elegido.slug) ?? []), t]);
    return elegido;
  };

  const nuevoPedido = (t: number, solicitante?: Colaborador): Pedido => {
    const c = solicitante ?? elegirSolicitante(t);
    const lineas = armarLineas(c);
    return {
      folio: '',
      solicitante: c,
      creado: t,
      lineas,
      observaciones: observacionesPara(c, t, lineas),
      estado: 'Pendiente',
      motivo: MOTIVO.pendiente,
      eventos: [],
    };
  };

  const registrar = (p: Pedido) => {
    p.eventos = [
      { de: 'Nuevo', a: 'Pendiente', actor: actorEmpleado(p.solicitante), nota: MOTIVO.registrado, descuento: false, t: p.creado },
    ];
    p.estado = 'Pendiente';
    p.motivo = MOTIVO.pendiente;
  };
  const recibir = (p: Pedido, t: number) => {
    p.eventos.push({ de: 'Pendiente', a: 'En proceso', actor: quienAtiende(t), nota: MOTIVO.enProceso, descuento: false, t });
    p.estado = 'En proceso';
    p.motivo = MOTIVO.enProceso;
  };
  const atender = (p: Pedido, t: number) => {
    p.eventos.push({ de: 'En proceso', a: 'Atendido', actor: quienAtiende(t), nota: MOTIVO.atendido, descuento: true, t });
    p.estado = 'Atendido';
    p.motivo = MOTIVO.atendido;
  };
  const rechazar = (p: Pedido, t: number, motivo: string) => {
    p.eventos.push({ de: p.estado, a: 'Rechazado', actor: quienAtiende(t), nota: motivo, descuento: false, t });
    p.estado = 'Rechazado';
    p.motivo = motivo;
  };

  // Flujo normal: el almacén recibe al poco tiempo (o al abrir) y entrega
  // entre media hora y dos horas y media después.
  const tiempos = (creado: number) => {
    let recibido = creado + entre(4, 40) * MIN;
    if (!abierto(recibido)) recibido = siguienteApertura(recibido) + entre(5, 35) * MIN;
    let atendido = recibido + entre(25, 140) * MIN;
    if (!abierto(atendido)) atendido = siguienteApertura(atendido) + entre(20, 60) * MIN;
    return { recibido, atendido };
  };
  const procesar = (p: Pedido) => {
    registrar(p);
    const { recibido, atendido } = tiempos(p.creado);
    if (recibido < ahora) recibir(p, recibido);
    if (recibido < ahora && atendido < ahora) atender(p, atendido);
  };

  // 1) Lo que está en cola ahora mismo: pedidos recién llegados y otros en preparación.
  const cola: Pedido[] = [];
  const aperturaHoy = medianocheLocal(ahora) + horario(local(ahora).dow)[0] * MIN;
  const abiertoAhora = abierto(ahora) && ahora - aperturaHoy > 45 * MIN;
  const cierre = ultimoCierre(ahora);

  // Primero los que ya se están preparando; los pendientes llegaron después
  // (el almacén atiende en orden de llegada).
  const recepciones = abiertoAhora
    ? repartir(Math.max(aperturaHoy + 3 * MIN, ahora - 150 * MIN), ahora - 25 * MIN, 3)
    : repartir(cierre - 150 * MIN, cierre - 35 * MIN, 2);
  for (const recibido of recepciones) {
    const p = nuevoPedido(recibido - entre(12, 40) * MIN);
    registrar(p);
    recibir(p, recibido);
    cola.push(p);
  }
  const ultimoEnProceso = Math.max(...cola.map((p) => p.creado));

  const ventanaPendientes: [number, number] = abiertoAhora
    ? [Math.max(ahora - 90 * MIN, ultimoEnProceso + 3 * MIN), ahora - 3 * MIN]
    : [Math.max(cierre - 40 * MIN, ultimoEnProceso + 3 * MIN), Math.min(ahora - 3 * MIN, cierre + 4 * HORA)];
  if (ventanaPendientes[1] - ventanaPendientes[0] < 15 * MIN) {
    ventanaPendientes[0] = ventanaPendientes[1] - 40 * MIN;
  }
  const horasPendientes = repartir(...ventanaPendientes, 5);
  const horaLibre = horasPendientes.splice(entero(0, horasPendientes.length - 1), 1)[0];
  for (const t of horasPendientes) {
    const p = nuevoPedido(t);
    registrar(p);
    cola.push(p);
  }
  // Una solicitud libre de barra (sin producto de catálogo) entre las pendientes.
  const libre = nuevoPedido(horaLibre, alguno(EMPLEADOS.filter((c) => c.tipo === 'Barra')));
  libre.lineas = [lineaLibre('Jarra para espumar leche de 600 ml (la anterior se dañó)')];
  libre.observaciones = libre.lineas[0].nombre;
  registrar(libre);
  cola.push(libre);

  // 2) Historial de la semana, que termina antes de la cola.
  const inicioCola = Math.min(...cola.map((p) => p.creado));
  const historicos: Pedido[] = [];
  const desde = ahora - 7 * DIA + 15 * MIN;
  const hasta = inicioCola - 75 * MIN;
  const cuantos = TOTAL_PEDIDOS - cola.length - 1; // uno más será el duplicado
  const horas = Array.from({ length: cuantos }, () => horaHistorica(desde, hasta)).sort((a, b) => a - b);
  for (const t of horas) {
    const p = nuevoPedido(t);
    procesar(p);
    historicos.push(p);
  }

  // 3) Casos especiales sobre pedidos atendidos de días anteriores.
  const candidatos = historicos.filter(
    (p) => p.estado === 'Atendido' && p.creado > ahora - 6 * DIA && p.creado < ahora - 30 * HORA
  );
  const tomar = (filtro: (p: Pedido) => boolean): Pedido | undefined => {
    const opciones = candidatos.filter(filtro);
    const elegido = opciones.length > 0 ? alguno(opciones) : undefined;
    if (elegido) candidatos.splice(candidatos.indexOf(elegido), 1);
    return elegido;
  };

  // Pedido grande de leche de avena que no se pudo surtir.
  const sinExistencia =
    tomar((p) => p.solicitante.tipo === 'Barra' && [4, 5].includes(local(p.creado).dow)) ??
    tomar((p) => p.solicitante.tipo === 'Barra');
  if (sinExistencia && catalogo.has('LAC-003')) {
    sinExistencia.lineas = [linea('LAC-003', 24), linea('JAR-001', 2)].filter((l): l is Linea => l !== null);
    sinExistencia.observaciones = [4, 5].includes(local(sinExistencia.creado).dow)
      ? 'Evento del fin de semana: bebidas con leche vegetal'
      : 'Promoción de la semana: bebidas con leche vegetal';
    registrar(sinExistencia);
    rechazar(sinExistencia, tiempos(sinExistencia.creado).recibido, MOTIVO.sinExistencia);
  }

  // Pedido que la sucursal canceló cuando ya se estaba preparando.
  const cancelado = tomar(() => true);
  if (cancelado) {
    const { recibido } = tiempos(cancelado.creado);
    registrar(cancelado);
    recibir(cancelado, recibido);
    rechazar(cancelado, recibido + entre(15, 50) * MIN, MOTIVO.cancelado);
  }

  // Solicitud libre ya atendida.
  const filtros = tomar((p) => p.solicitante.tipo === 'Barra');
  if (filtros) {
    filtros.lineas = [lineaLibre('Filtros de papel para método V60 (2 paquetes)')];
    filtros.observaciones = filtros.lineas[0].nombre;
  }

  // Una sucursal mandó dos veces el mismo pedido; el segundo se rechaza.
  const especiales: Pedido[] = [];
  const original = tomar((p) => p.solicitante.tipo === 'Barra' || p.solicitante.tipo === 'Caja');
  if (original) {
    const dup: Pedido = {
      ...original,
      creado: original.creado + entre(2, 7) * MIN,
      lineas: original.lineas.map((l) => ({ ...l })),
      eventos: [],
      duplicadoDe: original,
    };
    registrar(dup);
    const recepcion = original.eventos.find((e) => e.a === 'En proceso')?.t ?? dup.creado + 10 * MIN;
    rechazar(dup, Math.max(recepcion, dup.creado + 4 * MIN) + entre(1, 4) * MIN, MOTIVO.duplicado);
    especiales.push(dup);
  }

  const pedidos = [...historicos, ...especiales, ...cola].sort((a, b) => a.creado - b.creado);

  // Folios con la misma forma que genera la aplicación: SC-AAMMDD-XXXX.
  const ALFABETO = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const usados = new Set<string>();
  for (const p of pedidos) {
    const l = local(p.creado);
    const base = `SC-${String(l.y).slice(-2)}${String(l.mo + 1).padStart(2, '0')}${String(l.d).padStart(2, '0')}-`;
    let folio = '';
    do {
      folio = base + Array.from({ length: 4 }, () => ALFABETO[entero(0, 35)]).join('');
    } while (usados.has(folio));
    usados.add(folio);
    p.folio = folio;
  }
  for (const p of pedidos) {
    if (!p.duplicadoDe) continue;
    const nota = `${MOTIVO.duplicado} (${p.duplicadoDe.folio})`;
    p.motivo = nota;
    p.eventos[p.eventos.length - 1].nota = nota;
  }

  // 4) Existencias finales: lo abierto (pendiente o en proceso) siempre se
  // puede surtir durante la presentación sin errores de existencia.
  const existencias = new Map<string, number>();
  for (const [sku, cant] of Object.entries(EXISTENCIA_FINAL)) if (catalogo.has(sku)) existencias.set(sku, cant);
  const abiertos = pedidos.filter((p) => p.estado === 'Pendiente' || p.estado === 'En proceso');
  for (const [sku, objetivo] of existencias) {
    const minimo = catalogo.get(sku)!.minimo;
    const demanda = () =>
      abiertos.reduce((s, p) => s + p.lineas.filter((l) => l.sku === sku).reduce((a, l) => a + l.cantidad, 0), 0);
    if (objetivo <= minimo) {
      // Mantener la alerta: se quitan líneas de este producto de los pedidos abiertos más recientes.
      for (const p of [...abiertos].reverse()) {
        if (demanda() <= objetivo) break;
        if (p.lineas.length > 1) p.lineas = p.lineas.filter((l) => l.sku !== sku);
      }
    }
    const pendiente = demanda();
    if (pendiente > objetivo) existencias.set(sku, pendiente + Math.ceil(pendiente * 0.2));
  }

  // Validaciones de coherencia antes de escribir nada.
  for (const p of pedidos) {
    if (p.lineas.length === 0) throw new Error(`El pedido ${p.folio} quedó sin líneas.`);
    let previo = 0;
    for (const e of p.eventos) {
      if (e.t < previo || e.t >= ahora) throw new Error(`Fechas incoherentes en ${p.folio}.`);
      previo = e.t;
    }
  }

  return { pedidos, existencias, auxiliar };
}

// ---------------------------------------------------------------------------
// Base de datos
// ---------------------------------------------------------------------------

async function buscarResponsable() {
  const filas = await db
    .select({ id: users.id, uid: users.uid, nombre: users.displayName })
    .from(users)
    .where(and(eq(users.role, 'almacen'), notLike(users.uid, `${PREFIJO_UID}%`)))
    .orderBy(asc(users.id))
    .limit(1);
  return filas[0] ?? null;
}

async function borrarDemo() {
  const resultado = await db.transaction(async (tx) => {
    const pedidos = await tx
      .delete(orders)
      .where(like(orders.requesterUid, `${PREFIJO_UID}%`))
      .returning({ id: orders.id });
    await tx.delete(orderAuditLogs).where(like(orderAuditLogs.changedByUid, `${PREFIJO_UID}%`));
    const colaboradores = await tx
      .delete(users)
      .where(like(users.uid, `${PREFIJO_UID}%`))
      .returning({ id: users.id });
    return { pedidos: pedidos.length, colaboradores: colaboradores.length };
  });
  console.log(
    `Se borraron ${resultado.pedidos} pedidos y ${resultado.colaboradores} colaboradores de demostración.`
  );
  console.log('Tus usuarios, productos y existencias reales no se modificaron.');
}

async function generar() {
  const ahora = Date.now();
  const responsable = await buscarResponsable();
  const actorResponsable: Actor | null = responsable
    ? { uid: responsable.uid, nombre: responsable.nombre, rol: 'almacen' }
    : null;

  // Si el catálogo base no está cargado, se carga igual que con el botón de la aplicación.
  await seedDbCatalog(responsable?.uid ?? PREFIJO_UID + AUXILIAR.slug, responsable?.nombre ?? AUXILIAR.nombre);

  const filasCatalogo = await db
    .select({ id: products.id, sku: products.sku, nombre: products.name, unidad: products.unit, minimo: products.minStock, categoriaId: products.categoryId })
    .from(products)
    .where(eq(products.active, true));
  const catalogo = new Map<string, ProductoCatalogo>(filasCatalogo.map((p) => [p.sku, p]));

  const { pedidos, existencias, auxiliar } = generarPlan(ahora, catalogo, actorResponsable);

  const foliosReales = await db
    .select({ folio: orders.folio })
    .from(orders)
    .where(notLike(orders.requesterUid, `${PREFIJO_UID}%`));
  const ocupados = new Set(foliosReales.map((f) => f.folio));
  if (pedidos.some((p) => ocupados.has(p.folio))) {
    throw new Error('Un folio de prueba coincide con uno real; vuelve a correr el comando.');
  }

  // El sistema "empezó a usarse" unos días antes del primer pedido.
  const inicioSistema = medianocheLocal(ahora - 11 * DIA) + 10 * HORA;
  const inicioIso = new Date(inicioSistema).toISOString();

  // Último surtido de cada producto, para dejar quién y cuándo lo actualizó.
  const ultimoSurtido = new Map<number, Evento>();
  for (const p of pedidos) {
    const entrega = p.eventos.find((e) => e.a === 'Atendido');
    if (!entrega) continue;
    for (const l of p.lineas) {
      if (l.productId === null) continue;
      const previo = ultimoSurtido.get(l.productId);
      if (!previo || previo.t < entrega.t) ultimoSurtido.set(l.productId, entrega);
    }
  }

  await db.transaction(async (tx) => {
    // Demo anterior fuera (el detalle y la bitácora se borran en cascada).
    await tx.delete(orders).where(like(orders.requesterUid, `${PREFIJO_UID}%`));
    await tx.delete(orderAuditLogs).where(like(orderAuditLogs.changedByUid, `${PREFIJO_UID}%`));

    const plantilla = [
      ...EMPLEADOS.map((c) => ({ slug: c.slug, nombre: c.nombre, area: c.area, rol: 'empleado' })),
      { slug: AUXILIAR.slug, nombre: AUXILIAR.nombre, area: AUXILIAR.area, rol: 'almacen' },
    ];
    const uids = plantilla.map((c) => PREFIJO_UID + c.slug);
    await tx.delete(users).where(and(like(users.uid, `${PREFIJO_UID}%`), notInArray(users.uid, uids)));

    const guardados = await tx
      .insert(users)
      .values(
        plantilla.map((c, i) => {
          // Altas repartidas en los dos días siguientes al arranque, en horario de oficina.
          const alta = new Date(
            inicioSistema + (c.rol === 'almacen' ? 40 * MIN : Math.floor(i / 3) * DIA + (i % 3) * 150 * MIN + entero(5, 45) * MIN)
          );
          return {
            uid: PREFIJO_UID + c.slug,
            email: `${c.slug.replace(/-/g, '.')}@${DOMINIO_CORREO}`,
            displayName: c.nombre,
            role: c.rol,
            area: c.area,
            active: true,
            createdAt: alta,
            updatedAt: alta,
          };
        })
      )
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: sql`excluded.email`,
          displayName: sql`excluded.nombre`,
          role: sql`excluded.rol`,
          area: sql`excluded.sucursal`,
          active: sql`true`,
          createdAt: sql`excluded.creado_en`,
          updatedAt: sql`excluded.actualizado_en`,
        },
      })
      .returning({ id: users.id, uid: users.uid });

    const idPorUid = new Map(guardados.map((g) => [g.uid, g.id]));
    if (responsable) idPorUid.set(responsable.uid, responsable.id);
    const idDe = (uid: string) => {
      const id = idPorUid.get(uid);
      if (id === undefined) throw new Error(`Usuario sin id: ${uid}`);
      return id;
    };

    const insertados = await tx
      .insert(orders)
      .values(
        pedidos.map((p) => {
          const ultimo = p.eventos[p.eventos.length - 1];
          const almacen = ultimo.actor.rol === 'almacen' ? ultimo.actor : null;
          return {
            folio: p.folio,
            requesterId: idDe(PREFIJO_UID + p.solicitante.slug),
            requesterUid: PREFIJO_UID + p.solicitante.slug,
            requesterName: p.solicitante.nombre,
            requesterArea: p.solicitante.area,
            status: p.estado,
            notes: p.observaciones,
            statusReason: p.motivo,
            attendedByUid: almacen?.uid ?? '',
            attendedByName: almacen?.nombre ?? '',
            createdAt: new Date(p.creado),
            updatedAt: new Date(ultimo.t),
          };
        })
      )
      .returning({ id: orders.id, folio: orders.folio });
    const idPedido = new Map(insertados.map((r) => [r.folio, r.id]));

    await tx.insert(orderItems).values(
      pedidos.flatMap((p) =>
        p.lineas.map((l) => ({
          orderId: idPedido.get(p.folio)!,
          productId: l.productId,
          sku: l.sku,
          productName: l.nombre,
          unit: l.unidad,
          quantity: l.cantidad,
          createdAt: new Date(p.creado),
        }))
      )
    );

    await tx.insert(orderAuditLogs).values(
      pedidos.flatMap((p) =>
        p.eventos.map((e) => ({
          orderId: idPedido.get(p.folio)!,
          fromStatus: e.de,
          toStatus: e.a,
          changedById: idDe(e.actor.uid),
          changedByUid: e.actor.uid,
          changedByName: e.actor.nombre,
          changedByRole: e.actor.rol,
          reason: e.nota,
          stockDeducted: e.descuento,
          createdAt: new Date(e.t),
        }))
      )
    );

    for (const [sku, cantidad] of existencias) {
      const prod = catalogo.get(sku)!;
      const ultimo = ultimoSurtido.get(prod.id);
      await tx
        .update(products)
        .set({
          stock: cantidad,
          createdAt: sql`LEAST(${products.createdAt}, ${inicioIso}::timestamptz)`,
          ...(ultimo
            ? { updatedAt: new Date(ultimo.t), updatedByUid: ultimo.actor.uid, updatedByName: ultimo.actor.nombre }
            : {}),
        })
        .where(eq(products.id, prod.id));
    }

    const categoriasUsadas = [...new Set(filasCatalogo.map((p) => p.categoriaId))];
    if (categoriasUsadas.length > 0) {
      await tx
        .update(categories)
        .set({
          createdAt: sql`LEAST(${categories.createdAt}, ${inicioIso}::timestamptz)`,
          updatedAt: sql`LEAST(${categories.updatedAt}, ${inicioIso}::timestamptz)`,
        })
        .where(inArray(categories.id, categoriasUsadas));
    }

    // Que el responsable de almacén aparezca dado de alta desde el arranque.
    if (responsable) {
      await tx
        .update(users)
        .set({ createdAt: sql`LEAST(${users.createdAt}, ${inicioIso}::timestamptz)` })
        .where(eq(users.id, responsable.id));
    }
  });

  // Resumen
  const porEstado = (e: Estado) => pedidos.filter((p) => p.estado === e).length;
  const fecha = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const bajoMinimo = [...existencias].filter(([sku, cant]) => cant <= catalogo.get(sku)!.minimo).length;
  const lineas = pedidos.reduce((s, p) => s + p.lineas.length, 0);
  const movimientos = pedidos.reduce((s, p) => s + p.eventos.length, 0);
  console.log('Datos de demostración listos (hora de la Ciudad de México).');
  console.log(`  Periodo: ${fecha.format(pedidos[0].creado)} a ${fecha.format(pedidos[pedidos.length - 1].creado)}`);
  console.log(
    `  Pedidos: ${pedidos.length} (Atendido ${porEstado('Atendido')}, En proceso ${porEstado('En proceso')}, ` +
      `Pendiente ${porEstado('Pendiente')}, Rechazado ${porEstado('Rechazado')})`
  );
  console.log(`  Líneas de detalle: ${lineas} · Movimientos en bitácora: ${movimientos}`);
  console.log(`  Colaboradores de prueba: ${EMPLEADOS.length + 1} · Productos en o bajo stock mínimo: ${bajoMinimo}`);
  console.log(
    responsable
      ? `  El almacén atendió como ${responsable.nombre} y ${auxiliar.nombre}.`
      : `  No hay un usuario real con rol de almacén: todo lo atendió ${auxiliar.nombre}.`
  );
  console.log('Recarga la página del sistema para verlos.');
}

const argumentos = process.argv.slice(2);
const tarea = argumentos.includes('--borrar') ? borrarDemo : generar;

tarea()
  .catch((error) => {
    console.error('No se pudieron generar los datos de demostración:');
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => createPool().end());
