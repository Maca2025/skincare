// ══════════════════════════════════════════════════════════════════════════
// MATRIZ DE ACTIVOS  ·  MODELO FUNCIÓN × ZONA   (refactor 2026-07-25)
//
// QUÉ CAMBIÓ Y POR QUÉ
// Antes un producto declaraba ejes YA MEZCLADOS con la zona (`firmeza` para
// cara, `cuello_firmeza`, `cuerpo_firmeza`...). Eso obligaba a decidir de
// antemano, y a mano, a qué zonas llegaba cada producto — con el resultado de
// que 7 productos tenían valores de cuello inventados a partir del texto de su
// nota, y un factor de dilución 0.85 igual de inventado.
//
// Ahora se separan las dos preguntas, que nunca fueron la misma:
//   · PRODUCT_DOSE  → QUÉ HACE el producto (potencia por FUNCIÓN, sin zona).
//   · La zona la aporta el REGISTRO de la aplicación (dato real, no supuesto).
//   · PRODUCT_ZONAS → zonas por defecto: preselección en el picker y cálculo
//                     del histórico anterior a que se registraran zonas.
//   · ZONAS_APTAS   → dónde PUEDE ir el producto (aptitud), que es una
//                     pregunta distinta de dónde le entregaste estímulo.
//
// El eje de Progreso se COMPONE: eje = función × zona. Así, aplicar la
// tretinoína marcando cara+cuello alimenta `textura` y `cuello_textura` con la
// MISMA potencia, sin dilución (se retiró a petición de la usuaria: solo se
// justificaba en productos de dosis medida, y para una crema simplemente te
// sirves más).
//
// POTENCIA 0-100 por función. Rúbrica:
//   90-100  estándar de oro / grado prescripción a concentración eficaz
//   75-89   activo OTC fuerte con evidencia clínica a concentración eficaz
//   55-74   activo de soporte sólido
//   35-54   contribución moderada
//   15-34   adyuvante marginal
//        0  no toca esa función
//
// `null` = protección: se toma spfScoreOf(p), una sola fuente de verdad para la
// calibración UVA.
// ══════════════════════════════════════════════════════════════════════════

const FUNCIONES = {
  proteccion: { icon: '🛡️', label: 'Protección solar', color: '#C4818A' },
  aclarado: { icon: '🎯', label: 'Aclarado / pigmentación', color: '#C47A00' },
  textura: { icon: '🔬', label: 'Renovación, textura y poros', color: '#7E6BB0' },
  barrera: { icon: '💧', label: 'Barrera e hidratación', color: '#3A8A7A' },
  firmeza: { icon: '🧬', label: 'Firmeza / colágeno', color: '#B0567E' },
  queratolitico: { icon: '🦶', label: 'Queratolítico', color: '#8A6A00' },
  capilar: { icon: '💇', label: 'Cuidado capilar', color: '#5B8FA8' },
  labial: { icon: '💋', label: 'Cuidado labial', color: '#A8455E' },
};

// Zonas del cuerpo. `orden` fija cómo se listan en el picker y en Progreso.
// `soloFuncion` marca las zonas que admiten UNA sola función: no tiene sentido
// un eje de "firmeza de pies" ni de "aclarado de cabello".
const ZONAS = {
  cara: { icon: '😊', label: 'Cara', orden: 1 },
  cuello: { icon: '🦢', label: 'Cuello y escote', orden: 2 },
  cuerpo: { icon: '🧴', label: 'Cuerpo', orden: 3 },
  manos: { icon: '✋', label: 'Manos y brazos', orden: 4 },
  pies: { icon: '🦶', label: 'Pies', orden: 5, soloFuncion: 'queratolitico' },
  labios: { icon: '💋', label: 'Labios', orden: 6, soloFuncion: 'labial' },
  cabello: { icon: '💇', label: 'Cabello', orden: 7, soloFuncion: 'capilar' },
};

// ── EJES = FUNCIÓN × ZONA ───────────────────────────────────────────────────
// Las CLAVES se conservan idénticas a las de antes del refactor (`firmeza`,
// `cuello_firmeza`, `manos`, `pies`...) para no invalidar la calibración ni los
// techos recalibrados con datos reales el 2026-07-23. `ejeKey(zona, funcion)`
// en app.js reproduce exactamente este naming: cara va sin prefijo, las zonas
// monofunción usan su propio nombre.
//
// techoDiario  = dosis máxima útil en un día (rendimientos decrecientes).
//
// diasPiso y diasTecho reemplazan al viejo `diasIdeales`, que hacía DOS trabajos
// incompatibles: era a la vez la meta y el límite. Un solo número no puede ser
// las dos cosas, y esa era la causa técnica de la rigidez: con textura en 4,
// seis noches de tretinoína ya disparaban "1 día de más con retinoide" — la app
// contaba como exceso justo lo que se quería hacer.
//
// diasPiso   = META. Días ACTIVOS por semana que se buscan como mínimo. Se mide
//              en días con cualquier dosis (no en dosis acumulada): así un piso
//              siempre es cumplible con el producto que haya. Alimenta la marca
//              en la barra y la urgencia de la sugerencia del día.
//              `cuerpo_aclarado` va en 0 a propósito: ZONAS_APTAS_OVERRIDE fija
//              los productos de kójico en 'manos', así que el eje no tiene con
//              qué llenarse y un piso ahí sería una alarma inapagable.
//              Los pisos de cuerpo_barrera, manos, pies, cabello y labios se
//              BAJARON el 11-ago contra 41 días de datos reales: estaban puestos
//              en 3-5 días y Maca lleva semanas en 0-2. Siete alarmas simultáneas
//              el día uno no son un empujón, son ruido — y un indicador que se
//              ignora ya no es un indicador. Se suben cuando sean hábito. El
//              detalle, semana por semana, en claude/calibracion-datos-reales.md.
// diasTecho  = LÍMITE. Denominador de la barra (100% = techoDiario × diasTecho)
//              y umbral del aviso de sobre-exposición. Pasarse del piso NO
//              penaliza; pasarse del techo avisa.
//
// Verificado el 11-ago-2026: sólo `textura` y `cuello_textura` cambian de
// denominador (4 → 6). Los otros 21 ejes ya tenían diasIdeales = diasTecho, así
// que sus barras históricas no se mueven.
const DOSE_AXES = {
  proteccion: { zona: 'cara', funcion: 'proteccion', icon: '🛡️', label: 'Protección solar', color: '#C4818A', techoDiario: 500, diasPiso: 7, diasTecho: 7 },
  aclarado: { zona: 'cara', funcion: 'aclarado', icon: '🎯', label: 'Aclarado / pigmentación', color: '#C47A00', techoDiario: 370, diasPiso: 5, diasTecho: 7 },
  textura: { zona: 'cara', funcion: 'textura', icon: '🔬', label: 'Renovación, textura y poros', color: '#7E6BB0', techoDiario: 265, diasPiso: 3, diasTecho: 6 },
  barrera: { zona: 'cara', funcion: 'barrera', icon: '💧', label: 'Barrera e hidratación', color: '#3A8A7A', techoDiario: 460, diasPiso: 6, diasTecho: 7 },
  firmeza: { zona: 'cara', funcion: 'firmeza', icon: '🧬', label: 'Firmeza / colágeno', color: '#B0567E', techoDiario: 200, diasPiso: 4, diasTecho: 6 },
  cuello_proteccion: { zona: 'cuello', funcion: 'proteccion', icon: '🛡️', label: 'Protección solar', color: '#C4818A', techoDiario: 500, diasPiso: 7, diasTecho: 7 },
  cuello_aclarado: { zona: 'cuello', funcion: 'aclarado', icon: '🎯', label: 'Aclarado / pigmentación', color: '#C47A00', techoDiario: 135, diasPiso: 3, diasTecho: 7 },
  cuello_textura: { zona: 'cuello', funcion: 'textura', icon: '🔬', label: 'Renovación, textura y poros', color: '#7E6BB0', techoDiario: 110, diasPiso: 2, diasTecho: 6 },
  cuello_barrera: { zona: 'cuello', funcion: 'barrera', icon: '💧', label: 'Barrera e hidratación', color: '#3A8A7A', techoDiario: 150, diasPiso: 5, diasTecho: 7 },
  cuello_firmeza: { zona: 'cuello', funcion: 'firmeza', icon: '🧬', label: 'Firmeza / colágeno', color: '#B0567E', techoDiario: 170, diasPiso: 3, diasTecho: 6 },
  cuerpo_proteccion: { zona: 'cuerpo', funcion: 'proteccion', icon: '🛡️', label: 'Protección solar', color: '#C4818A', techoDiario: 500, diasPiso: 7, diasTecho: 7 },
  cuerpo_aclarado: { zona: 'cuerpo', funcion: 'aclarado', icon: '🎯', label: 'Aclarado / pigmentación', color: '#C47A00', techoDiario: 90, diasPiso: 0, diasTecho: 7 },  // PROVISIONAL — sin datos reales todavía
  cuerpo_textura: { zona: 'cuerpo', funcion: 'textura', icon: '🔬', label: 'Renovación, textura y poros', color: '#7E6BB0', techoDiario: 80, diasPiso: 2, diasTecho: 3 },
  cuerpo_barrera: { zona: 'cuerpo', funcion: 'barrera', icon: '💧', label: 'Barrera e hidratación', color: '#3A8A7A', techoDiario: 95, diasPiso: 3, diasTecho: 7 },
  cuerpo_firmeza: { zona: 'cuerpo', funcion: 'firmeza', icon: '🧬', label: 'Firmeza / colágeno', color: '#B0567E', techoDiario: 75, diasPiso: 2, diasTecho: 5 },
  manos_proteccion: { zona: 'manos', funcion: 'proteccion', icon: '🛡️', label: 'Protección solar', color: '#C4818A', techoDiario: 500, diasPiso: 7, diasTecho: 7 },
  manos: { zona: 'manos', funcion: 'aclarado', icon: '🎯', label: 'Aclarado / pigmentación', color: '#C47A00', techoDiario: 90, diasPiso: 1, diasTecho: 7 },
  manos_textura: { zona: 'manos', funcion: 'textura', icon: '🔬', label: 'Renovación, textura y poros', color: '#7E6BB0', techoDiario: 80, diasPiso: 2, diasTecho: 3 },  // PROVISIONAL — sin datos reales todavía
  manos_barrera: { zona: 'manos', funcion: 'barrera', icon: '💧', label: 'Barrera e hidratación', color: '#3A8A7A', techoDiario: 90, diasPiso: 5, diasTecho: 7 },  // PROVISIONAL — sin datos reales todavía
  manos_firmeza: { zona: 'manos', funcion: 'firmeza', icon: '🧬', label: 'Firmeza / colágeno', color: '#B0567E', techoDiario: 75, diasPiso: 2, diasTecho: 6 },  // PROVISIONAL — sin datos reales todavía
  pies: { zona: 'pies', funcion: 'queratolitico', icon: '🦶', label: 'Queratolítico', color: '#8A6A00', techoDiario: 85, diasPiso: 1, diasTecho: 7 },
  labios: { zona: 'labios', funcion: 'labial', icon: '💋', label: 'Cuidado labial', color: '#A8455E', techoDiario: 110, diasPiso: 2, diasTecho: 7 },
  cabello: { zona: 'cabello', funcion: 'capilar', icon: '💇', label: 'Cuidado capilar', color: '#5B8FA8', techoDiario: 70, diasPiso: 1, diasTecho: 3 },
};

// ── POTENCIA POR FUNCIÓN (sin zona) ─────────────────────────────────────────
// Un solo juego de números por producto. La zona la decide el registro.
const PRODUCT_DOSE = {
  '4a9ab636-db1f-424f-bcfc-7abc237c673c': { barrera: 45 },  // 345 Relief Cream Mist
  '7454f16a-51b3-44c9-b392-4d97b50038b8': { barrera: 35 },  // Aceite de Ducha PH5
  '6447629f-d5f2-4a83-b011-006b25cf18e3': { queratolitico: 90 },  // Aceite Urea 60%
  '0e30f2d7-ffc0-4d3e-879e-ff935c0edd2b': { textura: 95, firmeza: 85, aclarado: 75 },  // Adaferin Gel adapaleno 0.3%
  '5a327857-b34e-439d-95dc-b9461e8e8c62': { proteccion: null },  // Anthelios Spray Invisible SPF50+ Corporal
  'd62e61a3-0715-44c3-95bb-a402ca0f73cc': { proteccion: null, aclarado: 25 },  // Anthelios UV AIR Serum SPF 50+ (Tono Medio Natural)
  '57ff2048-f0d3-42a6-a9e5-8e56fb8a564e': { proteccion: null },  // Anthelios UVMune 400 SPF50
  '7006be2c-a220-428a-8a73-5bd13e0169dd': { proteccion: null },  // Anthelios UVMune 400 Fluido Tintado SPF50+
  '1b656610-fce5-45a6-b6e8-8ec33e209653': { aclarado: 70, barrera: 25 },  // Anti-Pigment Contorno de Ojos
  '9b91d98e-c293-4e27-8cf1-b5faae440bad': { textura: 20 },  // BALANCEFUL Pore Cleansing Foam
  'f5419858-d505-4621-9379-bdedad67dd50': { queratolitico: 85 },  // Barra Urea 60% (Aguacate + Jojoba)
  'd5332696-838e-4d79-9f4e-cde584f0aa91': { barrera: 65 },  // Barrier Support Serum
  '27826422-4e8b-47a3-a6a0-27f436ce2b26': { proteccion: null },  // Black Rice Airyfit Sunscreen
  '900a4aab-bed0-402c-bcb9-a01806886918': { barrera: 70, aclarado: 15 },  // Black Rice Probiotics Barrier Essence
  '20064300-8139-45ef-b803-4e4bf61d94bc': { barrera: 60, firmeza: 30 },  // Black Rice Probiotics NAD+ Serum Mist
  '86d57790-31c4-4db8-888f-ffdd6a2465c5': { barrera: 15 },  // Caffeine Eye Cream Stick
  'f4f4f34a-d243-41f3-9bb1-dc1ca966d035': { proteccion: null },  // Canmake Mermaid Skin Gel SPF50
  'b73336bc-ad0e-444b-b807-7956498daa5e': { barrera: 15 },  // Caudalie Beauty Elixir Bruma Facial
  '914a738d-a1f7-4657-9f84-53be8ad64b66': { barrera: 55 },  // Centella Ampoule (viaje)
  'd93e2cfd-b65c-4be1-86af-36fd64108486': { textura: 10 },  // Centella Ampoule Foam (viaje)
  '837c26e3-6b7c-438a-9664-e63d01d4a9e7': { textura: 10 },  // Centella Light Cleansing Oil (viaje)
  'bc6ce9fd-5335-456e-a111-367c21603699': { barrera: 60 },  // Centella Soothing Cream
  'acbcd16d-c0b0-4fc8-8130-7b61e076f801': { barrera: 35 },  // Centella Toning Toner (viaje)
  '3b90cc0e-7170-4f62-9e99-c582510d6361': { barrera: 55 },  // Ceramide Eye Cream Stick
  '22b2bb98-8431-4d40-8ffe-08f02f3db40b': { barrera: 65, aclarado: 15 },  // Cerave Eye Repair Cream
  '44b6586f-754c-49a0-b6f6-867d77bd2e44': { queratolitico: 45 },  // Crema con Lanolina
  'ce3327a3-a5d5-4737-8a2c-00f630a5a723': { firmeza: 50, barrera: 25 },  // epii HPT6 Ultra Drop 10%
  'c1c5984b-79ce-4b94-9596-9b877ce2d2de': { proteccion: null },  // Fusion Water Magic Repair Color SPF 50
  '9acbf2d9-0ce6-47e3-ada4-234a62449c9d': { aclarado: 40, firmeza: 45, textura: 15 },  // Isdinceutics Flavo-C Intense
  '08a6aa3b-46b0-482b-b5a9-d31171a2954c': { textura: 55, firmeza: 50, aclarado: 35, barrera: 25 },  // Isdinceutics Retinal Eyes
  'ce90f3f8-20be-4530-9ea7-acd695ab4501': { aclarado: 50, barrera: 45, textura: 20 },  // JUMISO Niacinamide 20 Serum
  // Alta del 18-dic-2026 (5 de 7). INCI de SkinSort (tercero). Los dos que
  // faltaban (COSRX Vitamin C 23 y numbuzin No.5) se calibraron el 28-dic, abajo.
  // haruharu en 45, debajo del JUMISO (50): niacinamida 4% sí tiene datos en
  // hiperpigmentación facial, pero no hay ensayo de TXA tópico en léntigos (su
  // evidencia es de melasma). Aclarado/firmeza 15 = niacinamida a % no
  // declarado y adenosina a nivel funcional: adyuvante marginal.
  '3984dd36-6809-42fc-aac4-0ef2052337e5': { barrera: 55 },  // COSRX Hyaluronic Acid Hydra Power Essence
  '724f6af3-88e1-49e6-aeac-69e3115bdc8b': { aclarado: 45, barrera: 30, textura: 15 },  // haruharu wonder Centella 4% TXA Dark Spot Go Away Serum
  '57775f91-ba6c-444b-9ed5-3638ec754acf': { barrera: 55, firmeza: 15 },  // iUNIK Beta-Glucan Power Moisture Serum
  'da1d0bcb-c4ae-4201-8a35-43ae1bc2cea1': { barrera: 60, aclarado: 15, firmeza: 15 },  // Isntree Hyaluronic Acid Water Essence
  '946ee138-95e3-426d-bac0-8ef963c1aca6': { barrera: 60 },  // Isntree Ultra-Low Molecular HA Serum
  'ee1f9f7f-dd3d-4dc0-87f2-a1713e18862a': { aclarado: 85, textura: 35 },  // Kisocare Ácido Azelaico 20%
  '311c4c36-c4cb-4812-9abf-1e2e7851f0c0': { barrera: 35, aclarado: 25, firmeza: 25 },  // Mary&May Tranexamic + Glutathione Eye Cream
  '75c24f04-cd51-40c8-a8c2-26b6aa66da70': { firmeza: 45, barrera: 50, aclarado: 25 },  // Numbuzin Essence No.9 NAD+ Bio Lifting-sil
  '8448938e-685f-4efd-bdb9-63738f216b3f': { barrera: 55, firmeza: 40, aclarado: 30, textura: 15 },  // Numbuzin Eye Cream No.9 NAD+ Retinol Volumetox
  '77523cc9-38dd-4016-9148-51343d36ccf7': { textura: 100, firmeza: 90, aclarado: 90 },  // Retin-A Tretinoína 0.1%
  'bc090811-c158-4bd2-b97a-6f83f0de7a24': { firmeza: 60, textura: 50, barrera: 30 },  // Retinol Body Cream (Vit E, Té Verde, Aloe)
  'ccea1f6a-4935-44ef-a70a-e332bc9b2b9c': { barrera: 70 },  // Crema Hidratante Diaria
  'd944830f-82e8-434e-8409-dd7a89997fd9': { barrera: 40, firmeza: 20 },  // Crema Reafirmante Cuello
  'c3e2d898-e5d3-4e00-879a-827e84a44854': { queratolitico: 65 },  // Crema Urea 40%
  'c6fac7f0-2900-4eb9-910d-440b65e5a53d': { queratolitico: 80 },  // Crema Urea 60% SA 2%
  '3d201bba-ff43-413e-b96b-3c443bec8057': { queratolitico: 85 },  // Crema Urea 70% SA 2%
  '786a92d8-a357-4053-9b4b-d5c96ae9e821': { queratolitico: 95 },  // Crema Urea 80%
  'dcff4486-a13e-4bef-a4d3-9fce38945ac2': { barrera: 55, firmeza: 45, textura: 35 },  // Crepe Corrector Body Lotion
  '2b41c15a-bbab-4a44-b583-476d0f11f3f9': { barrera: 75 },  // Dove Ceramidas Body Lotion
  'c495313f-4f9c-49a6-a672-13483a04f0f2': { proteccion: null, aclarado: 75 },  // Eucerin Pigment Control Tintado SPF50
  'ecef5283-7bdd-460b-a9a8-ccb917942c4c': { aclarado: 90, textura: 55, barrera: 10 },  // Finacea Ácido Azelaico 15%
  '999186d7-a30e-42c4-914f-b0b76f619b58': { textura: 50, aclarado: 20 },  // Glicoisdin 10 (antes "GlycoIsdin Serum"; no lleva vitamina C)
  '86cd48aa-fab8-43bf-8275-534d625268e8': { textura: 65 },  // Glycolic Acid 7%
  '3ba97655-b68a-4084-8bec-fd0c4aac09de': { textura: 25, aclarado: 15 },  // Glycolic Bright Gel Cleanser
  '6cfe7393-865c-4af0-b1bf-5d90e7cd52de': { aclarado: 15 },  // Hasselan Turmeric Lemon Kojic Acid Soap
  '5e0fd428-5d22-41ed-91d9-bcd57fddad20': { proteccion: null },  // Heliocare 360 Opti D Gel SPF50
  '17913609-6130-48bd-977e-45ee06379ff6': { barrera: 80, aclarado: 20, firmeza: 15 },  // Hyalu-Cica Moisture Cream
  '7daf598c-e5aa-402f-a26a-6662aa196be9': { proteccion: null },  // Hyalu-Cica Water-Fit Sun Serum
  '8a2eb58a-2c7e-47c7-8fe8-532d541e7803': { barrera: 60 },  // Hydro Boost Gel Cream
  'b4b6743b-2aa6-468f-9662-b6d9d1cc1736': { proteccion: null },  // Isdin Fotoprotector Wet Skin SPF50+
  '3c1c8b13-bf04-4cf2-a154-5f0d0e2be2ec': { proteccion: null },  // Isdin Fusion Water Color SPF50
  'c998b392-f91e-4ea5-a2b4-9acb871bcc20': { proteccion: null },  // Isdin Fusion Water SPF50
  'b3a581cd-c0fd-43e0-8c73-cf043bc7e5a4': { firmeza: 55, barrera: 55 },  // Kopher Curepair Derma Ampoule Mist
  '4c775124-b388-45d0-941f-77cf67c48148': { proteccion: null },  // L'Oréal UV Defender SPF50 PA++++
  '3cef35a0-bc27-440f-9d97-a19709ee2bb9': { capilar: 70 },  // Lambdapil Shampoo Anticaída
  'feac892a-7a0c-4647-9035-c5278c23cd19': { barrera: 70, firmeza: 30 },  // Laneige Cream Skin Toner & Moisturizer
  '23236746-4738-468c-b043-250f0db91ddb': { barrera: 25 },  // Limpiador Hidratante
  '0193747b-4c2f-4f7d-ac97-7565c98b94b6': { textura: 10 },  // Limpiador Oleoso
  'aea54bb5-6e67-4345-8801-d64239f3081f': { barrera: 60, aclarado: 45, firmeza: 40 },  // Medicube PDRN Pink Niacinamide Toner
  'e26cc8e4-79da-4389-baac-852263e51007': { aclarado: 70 },  // Melascreen Serum
  'f0797f0c-1ccc-42fa-b3c2-3ba82ecd419a': { firmeza: 60, barrera: 30 },  // Mercilen Golden Peptide Honeycomb Neck Mask
  '17bcd631-39a5-4f79-81c1-c494208c2cb1': { barrera: 10 },  // Mercilen Plant Extract Cleansing Cream
  'd2fa2faa-9408-41cf-8e86-3d3575ae2ac3': { textura: 40, barrera: 15 },  // Moisturizing Clay Mask (genérico)
  '1e59f9b3-18b8-4a98-91a0-376a0f8f72f8': { firmeza: 80, textura: 30, barrera: 15 },  // Multi-Peptide + Copper Peptides 1% Serum
  '6b2ab52e-8479-4016-a8eb-2a61864491f7': { firmeza: 55, barrera: 40 },  // Neck and Chest Firming Cream
  'c74e3fdb-3665-438e-9cbb-574459d0e87f': { textura: 65, aclarado: 55, barrera: 50 },  // Niacinamide 10% + Zinc 1% Serum
  '279908b4-2a58-4478-9bc0-2d067018e78a': { firmeza: 50, barrera: 45, aclarado: 30 },  // No.9 NAD+ Collagen Under Eye Patches
  '6d30d838-50c9-461c-a93a-7e32eba414f0': { proteccion: null },  // Nivea Sun Silky UV Stick SPF50
  '83f81d90-df90-4b65-897c-029c479acb62': { firmeza: 65, barrera: 45, aclarado: 25 },  // Numbuzin Toner No.9 NAD+ PDRN
  'be7a694e-0211-4d3f-b9ed-0c2d83f05943': { labial: 60 },  // Ollie Lip Hydrating Balm SPF50
  '34b622c4-e4bf-4289-b8a6-923632995796': { labial: 70 },  // PDRN Lip Serum
  'fd5ac61c-3146-49ed-813f-d3b0c4e097aa': { firmeza: 55, barrera: 45 },  // Peptide + HA Serum
  'a6451499-e856-4494-b68b-acdbbc038824': { textura: 55 },  // Poremizing Clay Stick Mask
  'dbe863ae-eb6d-42ad-9565-26cc6ed6e86f': { barrera: 55, textura: 45, aclarado: 25, firmeza: 15 },  // Poremizing Light Gel Cream
  '844e871d-3993-47ac-9fbc-d4fe3e7d6a82': { proteccion: null },  // Probio-Cica Glow Sun Ampoule
  '70f8c5ee-c241-41d4-bfe4-2cf4d52a7577': { textura: 95, firmeza: 85, aclarado: 70 },  // Retin-A Tretinoína 0.025%
  '05f7037d-f73b-4ff8-9081-c64afb2c5cf2': { textura: 40, firmeza: 45 },  // Retinol Overnight Lotion
  'a5953eaf-73e5-4ba9-80fa-9979641b62b8': { firmeza: 45, aclarado: 45, textura: 40, barrera: 25 },  // Revitalift Laser Day Cream
  '83fb4617-acd4-404c-80e5-f4dae81accb6': { textura: 35, barrera: 20 },  // SA Cleanser
  '106e6207-662c-451d-ac3c-5c8c1db73883': { aclarado: 60 },  // Sadoer Kojic Acid Hand Cream
  // Fusionado con 'Gel Ácido Salicílico 2%' [b464ed06] el 2026-07-25: era el
  // MISMO tubo dado de alta dos veces, en español y en inglés, y por eso vivía
  // en dos ejes que no se hablaban (pies · cara/cuerpo). Declara las DOS
  // funciones y `ejeKey` hace el resto: queratolítico solo cuenta en pies,
  // textura solo fuera de pies. `textura: 55` NO se tocó — es el valor con el
  // que se calcularon meses de cara.
  'd8085cbe-cae2-4f49-92b5-9f118c9fbdfb': { textura: 55, queratolitico: 60 },  // Salicylic Acid 2% Gel
  '5f197c24-5c60-4d16-8bb6-b0c80bd621f8': { textura: 75 },  // Salicylic Acid 2% Masque
  // Láctico 4.5% (bajo el rango clásico de 5-10%) + salicílico 0.45% (muy bajo
  // frente al 2% de referencia) + arrastre mecánico del relieve del pad. Es
  // exfoliación suave y frecuente, no un peel: queda por debajo de todos los
  // demás exfoliantes de esta matriz (BHA 2% = 85, masque = 75, toner = 70,
  // glicólico 7% = 65). Sin `barrera`: panthenol, centella y alantoína calman,
  // pero apuntarle barrera a una fórmula con alcohol denat en tercer lugar
  // sería inventar.
  'bffee3b5-000c-4a65-a9cb-815c27f96f42': { barrera: 45, firmeza: 20 },  // Ureadin Fusion Serum Lift Antiarrugas
  'a6422a1a-1588-4490-bc03-d2b80ade8ff5': { textura: 60, aclarado: 25 },  // Zero Pore Pad 2.0
  '50e32222-59b0-4b20-ad26-23b552f91239': { textura: 70 },  // Salicylic Acid 2% Spray
  // Niacinamida medida en 2.7-4%, panthenol y ceramidas NP/AP/EOP con
  // fitoesfingosina. Barrera 60: para un tónico es sólido, pero por debajo de
  // una crema de ceramidas que se queda en la piel. Textura 40 es el control de
  // sebo y apariencia de poro de la niacinamida, no exfoliación — no lleva
  // ácidos, así que NO entra en IRRITANTES. Aclarado 30: a 3-4% el efecto sobre
  // pigmento es adyuvante; el rango con evidencia sólida para manchas empieza
  // en 4-5% y esto no lo alcanza con seguridad.
  '35c79583-7aac-405a-b3ba-33276d379984': { barrera: 60, textura: 40, aclarado: 30 },  // Skin Balancing Pore-Reducing Toner
  '8d0912a7-441d-4e03-a344-e16076334dbe': { textura: 85 },  // Skin Perfecting 2% BHA
  '21a728f9-3cfa-43eb-a3fe-8a57d417240f': { barrera: 85 },  // Sleeping Pack Ceramidas + Cica
  '0dfd4acf-5300-4822-aa77-f048fa588cd8': { barrera: 30, textura: 15 },  // Spray Ácido Hipocloroso
  'b06008de-44b8-4d11-b6a8-0de0dc543bed': { aclarado: 50, firmeza: 60, textura: 20 },  // Suero Vitamina C 20%
  'c444b554-0e34-4da9-b28e-c3fb085ad9a6': { proteccion: null },  // Sunforgettable Total Protection Face Shield FLEX SPF 50
  '9c30b24f-9e2b-422c-8518-0536579cf894': { aclarado: 55, barrera: 40, textura: 35 },  // The Ordinary Saccharomyces Ferment 30% Milky Toner
  'f95c263b-102e-46c9-bc24-485bf192cdc9': { barrera: 40, firmeza: 35, aclarado: 30 },  // Tocobo Collagen Eye Gel Cream
  '2026eae7-7ae3-4596-b61f-8b3bb5cd2088': { proteccion: null },  // Tocobo Sun Stick Cotton Soft SPF50
  'd6f17e28-ccb7-4267-a588-5812bdfa2fde': { barrera: 85, aclarado: 20 },  // Toleriane Double Repair Face Moisturizer
  '110a2828-a348-41f3-93b6-bc2b7612d731': { textura: 70, aclarado: 30, barrera: 10 },  // Toner AHA BHA PHA + Niacinamide 2%
  'b71bc26f-a501-49eb-8461-c7485192ee48': { barrera: 35, firmeza: 20, aclarado: 20 },  // Ultramo Bruma Hidratante Niacinamida
  // Alta del 28-dic-2026 (40). INCI casi siempre de terceros y sin porcentajes:
  // potencias estimadas por posición en la lista y por comparación con lo que
  // ya estaba aquí. El clobetasol va en {} A PROPÓSITO: se registra, pero no es
  // cuidado capilar y no debe sumar a la barra. No "completarlo".
  'ce9ac5c9-874a-4bb8-b588-bd33bf9a8d8f': { barrera: 60, aclarado: 20 },  // Dr. Althea 345 Relief Serum
  '49e00872-d160-490e-8ee0-a968a2bdb6fd': { barrera: 65, aclarado: 20, firmeza: 15 },  // SKIN1004 Probio-Cica Intensive Ampoule
  '9c38b2ee-d3c0-43a3-9b92-e22a7f8ef18c': { barrera: 50 },  // SKIN1004 Poremizing Fresh Ampoule
  '3d9373f3-0ce6-4249-ae04-f6c338bd30ac': { aclarado: 70 },  // Eucerin Anti-Pigment Ultra-Light Serum
  'e183de74-6cc8-450f-a73c-5c0b37d8511f': { barrera: 60, aclarado: 25, firmeza: 15 },  // Torriden Dive In Pro Glow Serum
  '52a64903-028d-48c2-b8a5-8b095af02989': { barrera: 60 },  // Torriden Dive In Serum
  '680b3758-bc55-44fd-8eb0-09d407e2aeec': { textura: 65, firmeza: 60, aclarado: 45 },  // Isdinceutics Retinal Intense
  'fdedffba-811a-47ed-90c5-c80b7849f4e8': { textura: 50, aclarado: 20, barrera: 20 },  // Laneige Water Bank Aqua Facial
  'f8beda45-a044-4f89-b643-975739f99fec': { barrera: 70 },  // The Ordinary Rice Lipids + Ectoin Microemulsion
  '16a03b16-eb0e-4c93-b67c-03cef639db90': { barrera: 35 },  // Pyunkang Yul Mist Toner
  '4f98d8e3-b2dd-476a-a320-c64e4b3f78d8': { barrera: 45 },  // Pyunkang Yul Essence Toner
  '1d12f8b1-0411-42e1-83d9-550238d6498b': { barrera: 55 },  // Torriden Dive In Toner
  '1e4cdde2-1c53-496a-900d-f9fc23e4ecc3': { barrera: 30 },  // Clinique Moisture Surge Face Spray
  '4d3f1cda-a208-451a-92ff-4a88fa1a48c4': { barrera: 45 },  // Torriden Dive In Glow Mist
  '15d75bd9-0006-472f-91be-7c092adb0a62': { barrera: 45 },  // Dr. Althea Aqua Marine Jelly Mist
  '8e031011-f754-417a-aa6a-a9c2e1dc2102': { barrera: 40, textura: 15 },  // Round Lab 1025 Dokdo Toner
  '6fae1f5d-0009-4104-ae47-bb65736cf64b': { barrera: 50 },  // Round Lab Birch Juice Moisturizing Toner
  '56d4cf5e-1346-4952-a050-c1af265e5761': { barrera: 80, aclarado: 20, firmeza: 15 },  // SKIN1004 Probio-Cica Enrich Cream
  'ad25b738-9d27-4756-b82b-13bf609350b7': { barrera: 60, firmeza: 50 },  // epii Forte HPT6 Ultra Cream
  '4a903198-5e05-40d6-ab1a-e5ee53dfa62e': { barrera: 70, aclarado: 20 },  // Dr. Althea 345 Relief Cream
  '4f1d7843-a087-49f2-91df-7a0ecef0e32f': { barrera: 70, aclarado: 15, firmeza: 15 },  // epii Double Up Cream Ectoin & Panthenol
  'e1f61774-c067-4042-8efe-cc0a794708e8': { barrera: 60, aclarado: 25, firmeza: 20 },  // epii Double Up Cream NAD+ NMN & TXA
  '667b65d6-1c58-4a4e-b9de-fba5d205063f': { barrera: 60, aclarado: 25, textura: 20, firmeza: 15 },  // numbuzin No.3 Bifida Bakuchiol Zero Pore Milky Moisturizer
  'a82cf4a0-489e-4fb9-87a7-93b48df833f9': { barrera: 55 },  // Round Lab Birch Juice Moisturizing Soothing Gel
  '8e440e0d-6780-4406-84b7-9f28260f0531': { barrera: 60 },  // Isntree Hyaluronic Acid Aqua Gel Cream
  '4a8cd77e-1eea-47c9-855c-703dda1a0017': { barrera: 85 },  // Aestura Atobarrier 365 Cream
  'ed5afe9a-36c1-4133-b52a-71dea9187f5a': { barrera: 65 },  // Torriden Dive In Soothing Cream
  '8d4a9dcb-bb91-43bf-afa8-83d31165476c': { barrera: 65 },  // Abib Rice Probiotics Overnight Mask Barrier Jelly
  'a580271a-3114-42a3-9520-b3a4597cce2d': { barrera: 45, aclarado: 15, textura: 15 },  // SKIN1004 Poremizing Glow Wrapping Mask
  '33423b0b-63e7-411d-998c-b4d28b0359bf': { textura: 40, firmeza: 40, barrera: 25, aclarado: 15 },  // Dr. Althea Retinol Flat Iron Eye Roller
  '6a11b2fd-33dd-46fd-ae90-1ff66ab956cf': { barrera: 55, aclarado: 20, firmeza: 20 },  // Pyunkang Yul Black Tea Time Reverse Eye Cream
  '0bf4bf14-ac12-4bb8-bfff-45d904522a99': { barrera: 50, aclarado: 25, firmeza: 20 },  // Torriden Dive In Hydra-Glow Eye Patch
  '1c50d975-6d95-4c99-94b2-db9b84317a3b': { textura: 75, aclarado: 35 },  // Unleashia Two Step Zero Pore Overnight Bubble Mask
  '3ca21739-4ec3-4a9b-9d19-37aa165d3400': { textura: 10 },  // Torriden Dive In Cleansing Foam
  '2bd090fe-45db-423d-b886-1d47dc7207ae': { textura: 15 },  // haruharu wonder Black Rice Gentle Cleansing Gel
  '9056b243-536d-4a52-a1a4-04c190e529da': { capilar: 95 },  // Dersinet Minoxidil 5%
  '2077d7ef-a3ec-4e63-b8c7-37b35bc96ec6': { capilar: 75 },  // Ducray Kelual DS Intensive Champú
  '61a192cf-f451-49cc-853d-c75300d9dda1': { capilar: 60 },  // Ducray Kelual DS Intensive Spray Calmante
  '41be38db-a822-4603-ad61-7be36603c011': { capilar: 65 },  // ISDIN Lambdapil Melatonin Concentrate Spray
  '954bfc14-cef6-42cd-96dc-24e542857a93': {},  // Clobexpro Clobetasol 0.05%
  // Calibrados el 28-dic-2026 junto con la vitamina C (Brenner 85→50, Flavo-C
  // 65→40): en léntigos, la revisión de 2023 no confirmó aclaramiento visible,
  // y no podían quedar por encima de la tretinoína 0.025% (70). numbuzin igual
  // que haruharu: no hay ensayo de TXA tópico en léntigos.
  'a2d4b8ee-c39a-42a8-ba5f-6f6187e1361e': { aclarado: 50, firmeza: 60, textura: 20 },  // COSRX Advanced The Vitamin C 23 Serum
  'a5a951dc-eb12-4df7-89bf-f87807aeba1d': { aclarado: 45, barrera: 20 },  // numbuzin No.5 Glutathione TXA Ampoule
  // Alta del 28-dic-2026 (24): 19 protectores y 5 más. Los SPF van en null (los
  // puntúa spfScoreOf con sus tags). Celimax suma aclarado porque declara
  // niacinamida 5% y tranexámico 1%.
  'd359ef7a-69fb-473b-bbc0-5e90c772ed5f': { proteccion: null },  // Torriden Dive In Watery Moisture Sun Cream SPF50+
  'f44bd71b-170e-4fb1-99b2-d52ed7d9d9fc': { proteccion: null },  // SCINIC Enjoy Super Mild Sun Essence SPF50+
  '633386a7-867b-43b8-b15c-e98c7726a62c': { proteccion: null },  // Benton Cica Gel Sunscreen Serum SPF50+
  '22613794-1e28-4f22-9432-f9af70eece85': { proteccion: null, aclarado: 35 },  // Celimax Pore+Dark Spot Brightening Care Sunscreen SPF50+
  'abe6b404-b33f-4ae5-86df-ea996d4d9c29': { proteccion: null },  // Dr. Althea Aqua Glowing Sunscreen SPF50+
  '293a14ef-4719-489c-a91b-fe94acab99be': { proteccion: null },  // numbuzin No.9 NAD+ Peptides Dewy Sun Essence SPF50+
  'a70d08f8-6634-4d43-a5ee-51c0c3614383': { proteccion: null },  // numbuzin No.1 Clear Filter Sun Essence SPF50+
  '124ee911-b43e-4e65-aa8f-bae82ee4c925': { proteccion: null },  // Round Lab Birch Juice Moisturizing Tone-Up Sunscreen SPF50+
  '04b0d058-9011-4ee2-9356-53d2cb451d4e': { proteccion: null },  // VT PDRN Air Cloud Sunscreen SPF50+
  '7c88a698-9286-4936-8508-aabe13abbfa2': { proteccion: null },  // Tage Cica-Tree Water Jelly Sun Serum SPF50+
  '4c2dc2ad-5247-472f-aef8-118acfb19eb0': { proteccion: null },  // iUNIK Centella Calming Daily Sun Water SPF50+
  'b465f9ff-9180-4684-8321-c670eb88b167': { proteccion: null },  // haruharu wonder Black Rice Pure Mineral Relief Daily Sunscreen SPF50+
  '9451b08e-5f2d-4fa1-ae6e-16847501674e': { proteccion: null },  // SKIN1004 Centella Air-Fit Suncream Light SPF30
  'c8c27cf6-2134-4965-93d2-6ebdbd1cd012': { proteccion: null },  // Isdin Invisible Stick SPF50
  '60aecadd-4c44-4fe1-af77-f329a0dd294a': { proteccion: null },  // SKIN1004 Hyalu-Cica Silky-Fit Sun Stick SPF50+
  '497ba792-ce77-43ba-a935-1f6ec848bc88': { proteccion: null },  // SKIN1004 Poremizing Velvet Finish Sunscreen SPF50+
  '94602fcc-cd22-400a-be68-d1a206a97cb2': { proteccion: null },  // numbuzin No.3 Porcelain Base-Skip Tone Up Beige SPF50+
  '47af3d54-427b-42ec-842f-30f1c183fae7': { proteccion: null },  // Beauty of Joseon Tinted Mineral Dayscreen SPF30 (33N)
  'eb1b7869-6ac1-41da-9154-03465d7108d3': { textura: 10 },  // CeraVe Gel Limpiador Espumoso
  '3fb9db78-28a6-4963-b75c-26168c0b724d': { barrera: 55, firmeza: 15 },  // Isdinceutics Hyaluronic Concentrate
  '6f3dee5b-e2bb-4194-8c00-a9c34b9cf27b': { barrera: 45 },  // Isdinceutics Vital Eyes
  '417f2e58-5d4b-4d5e-9ffc-c0299a1e87f2': { capilar: 55 },  // Vichy Dercos Energizante Champú
  '25d81b90-3951-4bc6-a97e-1d18aa3be429': { textura: 60, aclarado: 25 },  // ISDIN Glicoisdin 15
  '73a850dd-2cf6-4bb9-b8ac-d2dce630c2bf': { proteccion: null },  // Isdin Fusion Water Magic SPF50
};

// ── ZONAS POR DEFECTO ───────────────────────────────────────────────────────
// ⚠️ LOS SPF FACIALES INCLUYEN 'cuello' A PROPÓSITO. Antes del refactor eso no
// vivía aquí sino en app.js, como una regla que derivaba `cuello_proteccion` de
// toda aplicación con `proteccion` (el "espejo"): la usuaria extiende siempre el
// protector de la cara al cuello. Al pasar a función × zona esa regla se retiró,
// y sin subir 'cuello' a estas listas el histórico de protección de cuello se
// habría ido a CERO de golpe. Ahora es dato explícito en vez de regla oculta,
// que era el objetivo del refactor.
// Dos usos: (1) preseleccionar el multipicker de zona al registrar, y (2)
// calcular el HISTÓRICO — los registros anteriores al refactor no traen zona, y
// se les aplica esta lista para que sus porcentajes no se muevan ni un punto.
const PRODUCT_ZONAS = {
  '4a9ab636-db1f-424f-bcfc-7abc237c673c': ['cara'],  // 345 Relief Cream Mist
  '7454f16a-51b3-44c9-b392-4d97b50038b8': ['cuerpo'],  // Aceite de Ducha PH5
  '6447629f-d5f2-4a83-b011-006b25cf18e3': ['pies'],  // Aceite Urea 60%
  '0e30f2d7-ffc0-4d3e-879e-ff935c0edd2b': ['cara'],  // Adaferin Gel adapaleno 0.3%
  '5a327857-b34e-439d-95dc-b9461e8e8c62': ['cuerpo', 'manos'],  // Anthelios Spray Invisible SPF50+ Corporal
  'd62e61a3-0715-44c3-95bb-a402ca0f73cc': ['cara', 'cuello', 'manos'],  // Anthelios UV AIR Serum SPF 50+ (Tono Medio Natural)
  '57ff2048-f0d3-42a6-a9e5-8e56fb8a564e': ['cara', 'cuello', 'manos'],  // Anthelios UVMune 400 SPF50
  '7006be2c-a220-428a-8a73-5bd13e0169dd': ['cara', 'cuello', 'manos'],  // Anthelios UVMune 400 Fluido Tintado SPF50+
  '1b656610-fce5-45a6-b6e8-8ec33e209653': ['cara'],  // Anti-Pigment Contorno de Ojos
  '9b91d98e-c293-4e27-8cf1-b5faae440bad': ['cara'],  // BALANCEFUL Pore Cleansing Foam
  'f5419858-d505-4621-9379-bdedad67dd50': ['pies'],  // Barra Urea 60% (Aguacate + Jojoba)
  'd5332696-838e-4d79-9f4e-cde584f0aa91': ['cara'],  // Barrier Support Serum
  '27826422-4e8b-47a3-a6a0-27f436ce2b26': ['cara', 'cuello', 'manos'],  // Black Rice Airyfit Sunscreen
  '900a4aab-bed0-402c-bcb9-a01806886918': ['cara'],  // Black Rice Probiotics Barrier Essence
  '20064300-8139-45ef-b803-4e4bf61d94bc': ['cara'],  // Black Rice Probiotics NAD+ Serum Mist
  '86d57790-31c4-4db8-888f-ffdd6a2465c5': ['cara'],  // Caffeine Eye Cream Stick
  'f4f4f34a-d243-41f3-9bb1-dc1ca966d035': ['cara', 'cuello', 'manos'],  // Canmake Mermaid Skin Gel SPF50
  'b73336bc-ad0e-444b-b807-7956498daa5e': ['cara'],  // Caudalie Beauty Elixir Bruma Facial
  '914a738d-a1f7-4657-9f84-53be8ad64b66': ['cara'],  // Centella Ampoule (viaje)
  'd93e2cfd-b65c-4be1-86af-36fd64108486': ['cara'],  // Centella Ampoule Foam (viaje)
  '837c26e3-6b7c-438a-9664-e63d01d4a9e7': ['cara'],  // Centella Light Cleansing Oil (viaje)
  'bc6ce9fd-5335-456e-a111-367c21603699': ['cara'],  // Centella Soothing Cream
  'acbcd16d-c0b0-4fc8-8130-7b61e076f801': ['cara'],  // Centella Toning Toner (viaje)
  '3b90cc0e-7170-4f62-9e99-c582510d6361': ['cara'],  // Ceramide Eye Cream Stick
  '22b2bb98-8431-4d40-8ffe-08f02f3db40b': ['cara'],  // Cerave Eye Repair Cream
  '44b6586f-754c-49a0-b6f6-867d77bd2e44': ['pies'],  // Crema con Lanolina
  'ce3327a3-a5d5-4737-8a2c-00f630a5a723': ['cara', 'cuello'],  // epii HPT6 Ultra Drop 10%
  'c1c5984b-79ce-4b94-9596-9b877ce2d2de': ['cara', 'cuello', 'manos'],  // Fusion Water Magic Repair Color SPF 50
  '9acbf2d9-0ce6-47e3-ada4-234a62449c9d': ['cara', 'cuello'],  // Isdinceutics Flavo-C Intense
  '08a6aa3b-46b0-482b-b5a9-d31171a2954c': ['cara'],  // Isdinceutics Retinal Eyes
  'ce90f3f8-20be-4530-9ea7-acd695ab4501': ['cara', 'cuello'],  // JUMISO Niacinamide 20 Serum
  // Alta del 18-dic-2026 (5 de 7).
  '3984dd36-6809-42fc-aac4-0ef2052337e5': ['cara', 'cuello'],  // COSRX Hyaluronic Acid Hydra Power Essence
  '724f6af3-88e1-49e6-aeac-69e3115bdc8b': ['cara', 'cuello'],  // haruharu wonder Centella 4% TXA Dark Spot Go Away Serum
  '57775f91-ba6c-444b-9ed5-3638ec754acf': ['cara', 'cuello'],  // iUNIK Beta-Glucan Power Moisture Serum
  'da1d0bcb-c4ae-4201-8a35-43ae1bc2cea1': ['cara', 'cuello'],  // Isntree Hyaluronic Acid Water Essence
  '946ee138-95e3-426d-bac0-8ef963c1aca6': ['cara', 'cuello'],  // Isntree Ultra-Low Molecular HA Serum
  'ee1f9f7f-dd3d-4dc0-87f2-a1713e18862a': ['cara', 'cuello'],  // Kisocare Ácido Azelaico 20%
  '311c4c36-c4cb-4812-9abf-1e2e7851f0c0': ['cara'],  // Mary&May Tranexamic + Glutathione Eye Cream
  '75c24f04-cd51-40c8-a8c2-26b6aa66da70': ['cara', 'cuello'],  // Numbuzin Essence No.9 NAD+ Bio Lifting-sil
  '8448938e-685f-4efd-bdb9-63738f216b3f': ['cara'],  // Numbuzin Eye Cream No.9 NAD+ Retinol Volumetox
  '77523cc9-38dd-4016-9148-51343d36ccf7': ['cara', 'cuello'],  // Retin-A Tretinoína 0.1%
  'bc090811-c158-4bd2-b97a-6f83f0de7a24': ['cuerpo'],  // Retinol Body Cream (Vit E, Té Verde, Aloe)
  'ccea1f6a-4935-44ef-a70a-e332bc9b2b9c': ['cara', 'cuerpo'],  // Crema Hidratante Diaria
  'd944830f-82e8-434e-8409-dd7a89997fd9': ['cuello'],  // Crema Reafirmante Cuello
  'c3e2d898-e5d3-4e00-879a-827e84a44854': ['pies'],  // Crema Urea 40%
  'c6fac7f0-2900-4eb9-910d-440b65e5a53d': ['pies'],  // Crema Urea 60% SA 2%
  '3d201bba-ff43-413e-b96b-3c443bec8057': ['pies'],  // Crema Urea 70% SA 2%
  '786a92d8-a357-4053-9b4b-d5c96ae9e821': ['pies'],  // Crema Urea 80%
  'dcff4486-a13e-4bef-a4d3-9fce38945ac2': ['cuerpo'],  // Crepe Corrector Body Lotion
  '2b41c15a-bbab-4a44-b583-476d0f11f3f9': ['cuerpo'],  // Dove Ceramidas Body Lotion
  'c495313f-4f9c-49a6-a672-13483a04f0f2': ['cara', 'cuello', 'manos'],  // Eucerin Pigment Control Tintado SPF50
  'ecef5283-7bdd-460b-a9a8-ccb917942c4c': ['cara', 'cuello'],  // Finacea Ácido Azelaico 15%
  '999186d7-a30e-42c4-914f-b0b76f619b58': ['cara'],  // Glicoisdin 10
  '86cd48aa-fab8-43bf-8275-534d625268e8': ['cara', 'cuerpo'],  // Glycolic Acid 7%
  '3ba97655-b68a-4084-8bec-fd0c4aac09de': ['cara', 'cuello'],  // Glycolic Bright Gel Cleanser
  '6cfe7393-865c-4af0-b1bf-5d90e7cd52de': ['manos'],  // Hasselan Turmeric Lemon Kojic Acid Soap
  '5e0fd428-5d22-41ed-91d9-bcd57fddad20': ['cuerpo', 'manos'],  // Heliocare 360 Opti D Gel SPF50
  '17913609-6130-48bd-977e-45ee06379ff6': ['cara'],  // Hyalu-Cica Moisture Cream
  '7daf598c-e5aa-402f-a26a-6662aa196be9': ['cara', 'cuello', 'manos'],  // Hyalu-Cica Water-Fit Sun Serum
  '8a2eb58a-2c7e-47c7-8fe8-532d541e7803': ['cara'],  // Hydro Boost Gel Cream
  'b4b6743b-2aa6-468f-9662-b6d9d1cc1736': ['cuerpo', 'manos'],  // Isdin Fotoprotector Wet Skin SPF50+
  '3c1c8b13-bf04-4cf2-a154-5f0d0e2be2ec': ['cara', 'cuello', 'manos'],  // Isdin Fusion Water Color SPF50
  'c998b392-f91e-4ea5-a2b4-9acb871bcc20': ['cara', 'cuello', 'manos'],  // Isdin Fusion Water SPF50
  'b3a581cd-c0fd-43e0-8c73-cf043bc7e5a4': ['cara'],  // Kopher Curepair Derma Ampoule Mist
  '4c775124-b388-45d0-941f-77cf67c48148': ['cara', 'cuello', 'manos'],  // L'Oréal UV Defender SPF50 PA++++
  '3cef35a0-bc27-440f-9d97-a19709ee2bb9': ['cabello'],  // Lambdapil Shampoo Anticaída
  'feac892a-7a0c-4647-9035-c5278c23cd19': ['cara'],  // Laneige Cream Skin Toner & Moisturizer
  '23236746-4738-468c-b043-250f0db91ddb': ['cara'],  // Limpiador Hidratante
  '0193747b-4c2f-4f7d-ac97-7565c98b94b6': ['cara'],  // Limpiador Oleoso
  'aea54bb5-6e67-4345-8801-d64239f3081f': ['cara'],  // Medicube PDRN Pink Niacinamide Toner
  'e26cc8e4-79da-4389-baac-852263e51007': ['cara'],  // Melascreen Serum
  'f0797f0c-1ccc-42fa-b3c2-3ba82ecd419a': ['cuello'],  // Mercilen Golden Peptide Honeycomb Neck Mask
  '17bcd631-39a5-4f79-81c1-c494208c2cb1': ['cara'],  // Mercilen Plant Extract Cleansing Cream
  'd2fa2faa-9408-41cf-8e86-3d3575ae2ac3': ['cara'],  // Moisturizing Clay Mask (genérico)
  '1e59f9b3-18b8-4a98-91a0-376a0f8f72f8': ['cara', 'cuello'],  // Multi-Peptide + Copper Peptides 1% Serum
  '6b2ab52e-8479-4016-a8eb-2a61864491f7': ['cuello'],  // Neck and Chest Firming Cream
  'c74e3fdb-3665-438e-9cbb-574459d0e87f': ['cara'],  // Niacinamide 10% + Zinc 1% Serum
  '279908b4-2a58-4478-9bc0-2d067018e78a': ['cara'],  // No.9 NAD+ Collagen Under Eye Patches
  '6d30d838-50c9-461c-a93a-7e32eba414f0': ['cara', 'cuello', 'manos'],  // Nivea Sun Silky UV Stick SPF50
  '83f81d90-df90-4b65-897c-029c479acb62': ['cara'],  // Numbuzin Toner No.9 NAD+ PDRN
  'be7a694e-0211-4d3f-b9ed-0c2d83f05943': ['labios'],  // Ollie Lip Hydrating Balm SPF50
  '34b622c4-e4bf-4289-b8a6-923632995796': ['labios'],  // PDRN Lip Serum
  'fd5ac61c-3146-49ed-813f-d3b0c4e097aa': ['cara', 'cuello'],  // Peptide + HA Serum
  'a6451499-e856-4494-b68b-acdbbc038824': ['cara'],  // Poremizing Clay Stick Mask
  'dbe863ae-eb6d-42ad-9565-26cc6ed6e86f': ['cara'],  // Poremizing Light Gel Cream
  '844e871d-3993-47ac-9fbc-d4fe3e7d6a82': ['cara', 'cuello', 'manos'],  // Probio-Cica Glow Sun Ampoule
  '70f8c5ee-c241-41d4-bfe4-2cf4d52a7577': ['manos'],  // Retin-A Tretinoína 0.025% — reasignada a manos y antebrazos el 18-sep-2026
  '05f7037d-f73b-4ff8-9081-c64afb2c5cf2': ['cuerpo'],  // Retinol Overnight Lotion
  'a5953eaf-73e5-4ba9-80fa-9979641b62b8': ['cara'],  // Revitalift Laser Day Cream
  '83fb4617-acd4-404c-80e5-f4dae81accb6': ['cara'],  // SA Cleanser
  '106e6207-662c-451d-ac3c-5c8c1db73883': ['manos'],  // Sadoer Kojic Acid Hand Cream
  // 'pies' entra por la fusión con b464ed06. Los registros anteriores quedaron
  // FIJADOS a {cara,cuerpo} en migracion-unificar-duplicados.sql (paso 2.0):
  // sin eso, meses de aplicaciones faciales empezarían a contar también en pies.
  'd8085cbe-cae2-4f49-92b5-9f118c9fbdfb': ['cara', 'cuerpo', 'pies'],  // Salicylic Acid 2% Gel
  '5f197c24-5c60-4d16-8bb6-b0c80bd621f8': ['cara'],  // Salicylic Acid 2% Masque
  // Solo cara por defecto. La categoría lo hace apto también en cuello, así que
  // el chip está ahí cuando lo quieras — pero con limoneno y aceites esenciales
  // encima de piel más fina, la preselección no debería empujarte a diario.
  'bffee3b5-000c-4a65-a9cb-815c27f96f42': ['cara', 'cuello'],  // Ureadin Fusion Serum Lift Antiarrugas
  'a6422a1a-1588-4490-bc03-d2b80ade8ff5': ['cara'],  // Zero Pore Pad 2.0
  '50e32222-59b0-4b20-ad26-23b552f91239': ['cuerpo'],  // Salicylic Acid 2% Spray
  // Cara y cuello: sin ácidos y con ceramidas, es de lo más seguro que puede
  // subir al cuello. Si prefieres que no se preseleccione ahí, quita 'cuello'
  // — no hay histórico que se mueva, el producto es nuevo.
  '35c79583-7aac-405a-b3ba-33276d379984': ['cara', 'cuello'],  // Skin Balancing Pore-Reducing Toner
  '8d0912a7-441d-4e03-a344-e16076334dbe': ['cara'],  // Skin Perfecting 2% BHA
  '21a728f9-3cfa-43eb-a3fe-8a57d417240f': ['cara'],  // Sleeping Pack Ceramidas + Cica
  '0dfd4acf-5300-4822-aa77-f048fa588cd8': ['cara'],  // Spray Ácido Hipocloroso
  'b06008de-44b8-4d11-b6a8-0de0dc543bed': ['cara'],  // Suero Vitamina C 20%
  'c444b554-0e34-4da9-b28e-c3fb085ad9a6': ['cara', 'cuello', 'manos'],  // Sunforgettable Total Protection Face Shield FLEX SPF 50
  // 'cuello' entra por la fusión con b6026bce (el mismo tónico catalogado como
  // exfoliante), que sí lo declaraba. Registros anteriores fijados a {cara} en
  // la migración. La POTENCIA no se fusionó: se conserva la del sobreviviente
  // para no mover el histórico de cara — las dos entradas estimaban lo mismo
  // con ≤10 puntos de diferencia, y ninguna es "más verdadera".
  '9c30b24f-9e2b-422c-8518-0536579cf894': ['cara', 'cuello'],  // The Ordinary Saccharomyces Ferment 30% Milky Toner
  'f95c263b-102e-46c9-bc24-485bf192cdc9': ['cara'],  // Tocobo Collagen Eye Gel Cream
  '2026eae7-7ae3-4596-b61f-8b3bb5cd2088': ['cara', 'cuello', 'manos'],  // Tocobo Sun Stick Cotton Soft SPF50
  'd6f17e28-ccb7-4267-a588-5812bdfa2fde': ['cara'],  // Toleriane Double Repair Face Moisturizer
  '110a2828-a348-41f3-93b6-bc2b7612d731': ['cara', 'cuello'],  // Toner AHA BHA PHA + Niacinamide 2%
  'b71bc26f-a501-49eb-8461-c7485192ee48': ['cara'],  // Ultramo Bruma Hidratante Niacinamida
  // Alta del 28-dic-2026 (40) y los dos calibrados ese día.
  'ce9ac5c9-874a-4bb8-b588-bd33bf9a8d8f': ['cara', 'cuello'],  // Dr. Althea 345 Relief Serum
  '49e00872-d160-490e-8ee0-a968a2bdb6fd': ['cara', 'cuello'],  // SKIN1004 Probio-Cica Intensive Ampoule
  '9c38b2ee-d3c0-43a3-9b92-e22a7f8ef18c': ['cara', 'cuello'],  // SKIN1004 Poremizing Fresh Ampoule
  '3d9373f3-0ce6-4249-ae04-f6c338bd30ac': ['cara', 'cuello'],  // Eucerin Anti-Pigment Ultra-Light Serum
  'e183de74-6cc8-450f-a73c-5c0b37d8511f': ['cara', 'cuello'],  // Torriden Dive In Pro Glow Serum
  '52a64903-028d-48c2-b8a5-8b095af02989': ['cara', 'cuello'],  // Torriden Dive In Serum
  '680b3758-bc55-44fd-8eb0-09d407e2aeec': ['cara', 'cuello'],  // Isdinceutics Retinal Intense
  'fdedffba-811a-47ed-90c5-c80b7849f4e8': ['cara', 'cuello'],  // Laneige Water Bank Aqua Facial
  'f8beda45-a044-4f89-b643-975739f99fec': ['cara', 'cuello'],  // The Ordinary Rice Lipids + Ectoin Microemulsion
  '16a03b16-eb0e-4c93-b67c-03cef639db90': ['cara', 'cuello'],  // Pyunkang Yul Mist Toner
  '4f98d8e3-b2dd-476a-a320-c64e4b3f78d8': ['cara', 'cuello'],  // Pyunkang Yul Essence Toner
  '1d12f8b1-0411-42e1-83d9-550238d6498b': ['cara', 'cuello'],  // Torriden Dive In Toner
  '1e4cdde2-1c53-496a-900d-f9fc23e4ecc3': ['cara', 'cuello'],  // Clinique Moisture Surge Face Spray
  '4d3f1cda-a208-451a-92ff-4a88fa1a48c4': ['cara', 'cuello'],  // Torriden Dive In Glow Mist
  '15d75bd9-0006-472f-91be-7c092adb0a62': ['cara', 'cuello'],  // Dr. Althea Aqua Marine Jelly Mist
  '8e031011-f754-417a-aa6a-a9c2e1dc2102': ['cara', 'cuello'],  // Round Lab 1025 Dokdo Toner
  '6fae1f5d-0009-4104-ae47-bb65736cf64b': ['cara', 'cuello'],  // Round Lab Birch Juice Moisturizing Toner
  '56d4cf5e-1346-4952-a050-c1af265e5761': ['cara', 'cuello'],  // SKIN1004 Probio-Cica Enrich Cream
  'ad25b738-9d27-4756-b82b-13bf609350b7': ['cara', 'cuello'],  // epii Forte HPT6 Ultra Cream
  '4a903198-5e05-40d6-ab1a-e5ee53dfa62e': ['cara', 'cuello'],  // Dr. Althea 345 Relief Cream
  '4f1d7843-a087-49f2-91df-7a0ecef0e32f': ['cara', 'cuello'],  // epii Double Up Cream Ectoin & Panthenol
  'e1f61774-c067-4042-8efe-cc0a794708e8': ['cara', 'cuello'],  // epii Double Up Cream NAD+ NMN & TXA
  '667b65d6-1c58-4a4e-b9de-fba5d205063f': ['cara', 'cuello'],  // numbuzin No.3 Bifida Bakuchiol Zero Pore Milky Moisturizer
  'a82cf4a0-489e-4fb9-87a7-93b48df833f9': ['cara', 'cuello'],  // Round Lab Birch Juice Moisturizing Soothing Gel
  '8e440e0d-6780-4406-84b7-9f28260f0531': ['cara', 'cuello'],  // Isntree Hyaluronic Acid Aqua Gel Cream
  '4a8cd77e-1eea-47c9-855c-703dda1a0017': ['cara', 'cuello'],  // Aestura Atobarrier 365 Cream
  'ed5afe9a-36c1-4133-b52a-71dea9187f5a': ['cara', 'cuello'],  // Torriden Dive In Soothing Cream
  '8d4a9dcb-bb91-43bf-afa8-83d31165476c': ['cara', 'cuello'],  // Abib Rice Probiotics Overnight Mask Barrier Jelly
  'a580271a-3114-42a3-9520-b3a4597cce2d': ['cara', 'cuello'],  // SKIN1004 Poremizing Glow Wrapping Mask
  '33423b0b-63e7-411d-998c-b4d28b0359bf': ['cara'],  // Dr. Althea Retinol Flat Iron Eye Roller
  '6a11b2fd-33dd-46fd-ae90-1ff66ab956cf': ['cara'],  // Pyunkang Yul Black Tea Time Reverse Eye Cream
  '0bf4bf14-ac12-4bb8-bfff-45d904522a99': ['cara'],  // Torriden Dive In Hydra-Glow Eye Patch
  '1c50d975-6d95-4c99-94b2-db9b84317a3b': ['cara', 'cuello'],  // Unleashia Two Step Zero Pore Overnight Bubble Mask
  '3ca21739-4ec3-4a9b-9d19-37aa165d3400': ['cara', 'cuello'],  // Torriden Dive In Cleansing Foam
  '2bd090fe-45db-423d-b886-1d47dc7207ae': ['cara', 'cuello'],  // haruharu wonder Black Rice Gentle Cleansing Gel
  '9056b243-536d-4a52-a1a4-04c190e529da': ['cabello'],  // Dersinet Minoxidil 5%
  '2077d7ef-a3ec-4e63-b8c7-37b35bc96ec6': ['cabello'],  // Ducray Kelual DS Intensive Champú
  '61a192cf-f451-49cc-853d-c75300d9dda1': ['cabello'],  // Ducray Kelual DS Intensive Spray Calmante
  '41be38db-a822-4603-ad61-7be36603c011': ['cabello'],  // ISDIN Lambdapil Melatonin Concentrate Spray
  '954bfc14-cef6-42cd-96dc-24e542857a93': ['cabello'],  // Clobexpro Clobetasol 0.05%
  'a2d4b8ee-c39a-42a8-ba5f-6f6187e1361e': ['cara', 'cuello'],  // COSRX Advanced The Vitamin C 23 Serum
  'a5a951dc-eb12-4df7-89bf-f87807aeba1d': ['cara', 'cuello'],  // numbuzin No.5 Glutathione TXA Ampoule
  // Alta del 28-dic-2026 (24).
  'd359ef7a-69fb-473b-bbc0-5e90c772ed5f': ['cara', 'cuello', 'manos'],  // Torriden Dive In Watery Moisture Sun Cream SPF50+
  'f44bd71b-170e-4fb1-99b2-d52ed7d9d9fc': ['cara', 'cuello', 'manos'],  // SCINIC Enjoy Super Mild Sun Essence SPF50+
  '633386a7-867b-43b8-b15c-e98c7726a62c': ['cara', 'cuello', 'manos'],  // Benton Cica Gel Sunscreen Serum SPF50+
  '22613794-1e28-4f22-9432-f9af70eece85': ['cara', 'cuello', 'manos'],  // Celimax Pore+Dark Spot Brightening Care Sunscreen SPF50+
  'abe6b404-b33f-4ae5-86df-ea996d4d9c29': ['cara', 'cuello', 'manos'],  // Dr. Althea Aqua Glowing Sunscreen SPF50+
  '293a14ef-4719-489c-a91b-fe94acab99be': ['cara', 'cuello', 'manos'],  // numbuzin No.9 NAD+ Peptides Dewy Sun Essence SPF50+
  'a70d08f8-6634-4d43-a5ee-51c0c3614383': ['cara', 'cuello', 'manos'],  // numbuzin No.1 Clear Filter Sun Essence SPF50+
  '124ee911-b43e-4e65-aa8f-bae82ee4c925': ['cara', 'cuello', 'manos'],  // Round Lab Birch Juice Moisturizing Tone-Up Sunscreen SPF50+
  '04b0d058-9011-4ee2-9356-53d2cb451d4e': ['cara', 'cuello', 'manos'],  // VT PDRN Air Cloud Sunscreen SPF50+
  '7c88a698-9286-4936-8508-aabe13abbfa2': ['cara', 'cuello', 'manos'],  // Tage Cica-Tree Water Jelly Sun Serum SPF50+
  '4c2dc2ad-5247-472f-aef8-118acfb19eb0': ['cara', 'cuello', 'manos'],  // iUNIK Centella Calming Daily Sun Water SPF50+
  'b465f9ff-9180-4684-8321-c670eb88b167': ['cara', 'cuello', 'manos'],  // haruharu wonder Black Rice Pure Mineral Relief Daily Sunscreen SPF50+
  '9451b08e-5f2d-4fa1-ae6e-16847501674e': ['cara', 'cuello', 'manos'],  // SKIN1004 Centella Air-Fit Suncream Light SPF30
  'c8c27cf6-2134-4965-93d2-6ebdbd1cd012': ['cara', 'cuello', 'manos'],  // Isdin Invisible Stick SPF50
  '60aecadd-4c44-4fe1-af77-f329a0dd294a': ['cara', 'cuello', 'manos'],  // SKIN1004 Hyalu-Cica Silky-Fit Sun Stick SPF50+
  '497ba792-ce77-43ba-a935-1f6ec848bc88': ['cara', 'cuello', 'manos'],  // SKIN1004 Poremizing Velvet Finish Sunscreen SPF50+
  '94602fcc-cd22-400a-be68-d1a206a97cb2': ['cara', 'cuello', 'manos'],  // numbuzin No.3 Porcelain Base-Skip Tone Up Beige SPF50+
  '47af3d54-427b-42ec-842f-30f1c183fae7': ['cara', 'cuello', 'manos'],  // Beauty of Joseon Tinted Mineral Dayscreen SPF30 (33N)
  'eb1b7869-6ac1-41da-9154-03465d7108d3': ['cara', 'cuello'],  // CeraVe Gel Limpiador Espumoso
  '3fb9db78-28a6-4963-b75c-26168c0b724d': ['cara', 'cuello'],  // Isdinceutics Hyaluronic Concentrate
  '6f3dee5b-e2bb-4194-8c00-a9c34b9cf27b': ['cara'],  // Isdinceutics Vital Eyes
  '417f2e58-5d4b-4d5e-9ffc-c0299a1e87f2': ['cabello'],  // Vichy Dercos Energizante Champú
  '25d81b90-3951-4bc6-a97e-1d18aa3be429': ['cara', 'cuello'],  // ISDIN Glicoisdin 15
  '73a850dd-2cf6-4bb9-b8ac-d2dce630c2bf': ['cara', 'cuello', 'manos'],  // Isdin Fusion Water Magic SPF50
};

const IRRITANTES = new Set([
  '70f8c5ee-c241-41d4-bfe4-2cf4d52a7577',  // Retin-A Tretinoína 0.025%
  '05f7037d-f73b-4ff8-9081-c64afb2c5cf2',  // Retinol Overnight Lotion
  // Alta del 17-ago (que nunca llegó al archivo) y bloque A del 18-sep-2026.
  '77523cc9-38dd-4016-9148-51343d36ccf7',  // Retin-A Tretinoína 0.1%
  '0e30f2d7-ffc0-4d3e-879e-ff935c0edd2b',  // Adaferin Gel adapaleno 0.3%
  '08a6aa3b-46b0-482b-b5a9-d31171a2954c',  // Isdinceutics Retinal Eyes — retinal, contorno de ojos
  '110a2828-a348-41f3-93b6-bc2b7612d731',  // Toner AHA BHA PHA + Niacinamide 2%
  '86cd48aa-fab8-43bf-8275-534d625268e8',  // Glycolic Acid 7%
  '8d0912a7-441d-4e03-a344-e16076334dbe',  // Skin Perfecting 2% BHA
  '5f197c24-5c60-4d16-8bb6-b0c80bd621f8',  // Salicylic Acid 2% Masque
  // Ácidos que se quedan en la piel: cuenta como noche de exfoliación y suma al
  // aviso de sobre-exposición. No va la misma noche que la tretinoína.
  'a6422a1a-1588-4490-bc03-d2b80ade8ff5',  // Zero Pore Pad 2.0
  'd8085cbe-cae2-4f49-92b5-9f118c9fbdfb',  // Salicylic Acid 2% Gel
  '50e32222-59b0-4b20-ad26-23b552f91239',  // Salicylic Acid 2% Spray
  '999186d7-a30e-42c4-914f-b0b76f619b58',  // Glicoisdin 10
  '3ba97655-b68a-4084-8bec-fd0c4aac09de',  // Glycolic Bright Gel Cleanser
  // Alta del 28-dic-2026. Fuera a propósito: 1025 Dokdo Toner (proteasa en
  // baja cantidad) y Black Rice Gentle Cleansing Gel (ácidos bajos, se enjuaga).
  '680b3758-bc55-44fd-8eb0-09d407e2aeec',  // Isdinceutics Retinal Intense — retinal, noche
  'fdedffba-811a-47ed-90c5-c80b7849f4e8',  // Laneige Water Bank Aqua Facial — AHA + BHA + PHA sin enjuague
  '33423b0b-63e7-411d-998c-b4d28b0359bf',  // Dr. Althea Retinol Flat Iron Eye Roller — retinol 0.1%, contorno de ojos
  '1c50d975-6d95-4c99-94b2-db9b84317a3b',  // Unleashia Two Step Zero Pore Overnight Bubble Mask — cuatro ácidos, toda la noche
  '25d81b90-3951-4bc6-a97e-1d18aa3be429',  // ISDIN Glicoisdin 15 — glicólico sin enjuague
  // Las tres filas de retinol corporal de Advanced Clinicals se fusionaron en
  // bc090811 el 2026-07-25: eran el mismo bote dado de alta tres veces.
  'bc090811-c158-4bd2-b97a-6f83f0de7a24',  // Retinol Body Cream (Vit E, Té Verde, Aloe)
]);
// ── ZONAS APTAS: DÓNDE PUEDE IR EL PRODUCTO ─────────────────────────────────
// Pregunta DISTINTA de PRODUCT_ZONAS. Aquélla dice dónde le entregaste
// estímulo; ésta dice dónde tiene sentido ponértelo. Confundirlas rompe el
// picker: filtrar candidatos por los ejes de dosis dejaba "Hidratantes ·
// cara+cuello" en CERO productos, porque ninguna crema facial tenía valores de
// cuello — y sin embargo todas sirven ahí.
//
// La aptitud se resuelve por CATEGORÍA, no producto por producto: es lo que
// evita que la lista se desincronice al dar de alta algo nuevo (regla 5).
//
// ── FUNDAMENTO CLÍNICO DE CADA RESTRICCIÓN ──────────────────────────────────
//
// CUELLO ← casi todo lo facial. Es piel facial más fina, con menos glándulas
//   sebáceas. Los retinoides y ácidos SÍ pueden ir, con la advertencia de que
//   irritan antes: la guía estándar es empezar 2-3 noches/semana y subir según
//   tolerancia, no copiar la frecuencia de la cara. Por eso el eje
//   `cuello_textura` conserva su aviso de sobre-exposición.
//
// CARA ← NO admite producto corporal. No es delicadeza: la piel facial mide
//   ~0.5 mm contra ~2 mm del cuerpo y tiene mucha mayor densidad sebácea, y las
//   lociones corporales se formulan más oclusivas y con fragancia (con
//   frecuencia 3-5 en escala comedogénica). El resultado típico es acné
//   cosmético. Misma razón para el SPF corporal en cara.
//
// PIES ← solo lo suyo, y no sale de ahí. La urea al 40-80% es queratolítica
//   sobre piel plantar, que es el tejido más grueso del cuerpo. En cara esa
//   concentración es agresiva; el rango facial de urea es 5-10%.
//
// CONTORNO DE OJOS ← se deja SOLO en cara por defecto. Físicamente el cuello
//   admite la fórmula (ambos son piel fina), pero la recomendación derma es
//   producto dedicado para cuello en vez de sustituirlo por el de ojos, y el
//   formato de contorno es pequeño y caro para cubrir cuello y escote. Si
//   prefieres poder marcarlo, agrega 'cuello' a esta línea.
//
// SPF FACIAL ← apto en cara, cuello y manos. Esto es lo que vuelve innecesarios
//   los 14 productos duplicados "(Manos)": existían solo porque no había forma
//   de decir "este protector me lo puse en las manos".
const ZONAS_APTAS_POR_CATEGORIA = {
  '🧼 Limpieza':        ['cara', 'cuello'],
  '💦 Toners':          ['cara', 'cuello'],
  '✨ Serums AM':       ['cara', 'cuello'],
  '💧 Hidratantes':     ['cara', 'cuello', 'manos'],
  '💊 Activos':         ['cara', 'cuello'],
  '🫧 Exfoliantes':     ['cara', 'cuello'],
  '👁️ Contorno Ojos':  ['cara'],
  '🌞 SPF Facial':      ['cara', 'cuello', 'manos'],
  // Sin 'cuello': la usuaria confirma que nunca se pone protector corporal ahí,
  // y ofrecerlo solo ensuciaba el picker de cuello. El cuello se cubre con los
  // SPF faciales, que sí lo declaran.
  '☀️ SPF Corporal':    ['cuerpo', 'manos'],
  '🧴 Cuerpo':          ['cuerpo', 'manos'],
  '✋ Manos':           ['manos', 'cuerpo'],
  '🦶 Pies':            ['pies'],
  '💋 Labios':          ['labios'],
};

// Excepciones que la categoría no puede adivinar. Se usan SOLO para RESTRINGIR
// o para añadir una zona que la categoría no contempla.
const ZONAS_APTAS_OVERRIDE = {
  // Exclusivos de cuello: están catalogados como Hidratantes, pero un producto
  // de cuello en la cara no aporta nada y ensucia el picker facial.
  '6b2ab52e-8479-4016-a8eb-2a61864491f7': ['cuello'],  // Neck and Chest Firming Cream
  'f0797f0c-1ccc-42fa-b3c2-3ba82ecd419a': ['cuello'],  // Golden Peptide Honeycomb Neck Mask
  'd944830f-82e8-434e-8409-dd7a89997fd9': ['cuello'],  // Crema Reafirmante Cuello — WEUD
  // Champú: ni es cuerpo ni es cara.
  '3cef35a0-bc27-440f-9d97-a19709ee2bb9': ['cabello'],  // Lambdapil Shampoo Anticaída
  // Cuero cabelludo, alta del 28-dic-2026.
  '9056b243-536d-4a52-a1a4-04c190e529da': ['cabello'],  // Dersinet Minoxidil 5%
  '2077d7ef-a3ec-4e63-b8c7-37b35bc96ec6': ['cabello'],  // Ducray Kelual DS Intensive Champú
  '61a192cf-f451-49cc-853d-c75300d9dda1': ['cabello'],  // Ducray Kelual DS Intensive Spray Calmante
  '41be38db-a822-4603-ad61-7be36603c011': ['cabello'],  // ISDIN Lambdapil Melatonin Concentrate Spray
  '954bfc14-cef6-42cd-96dc-24e542857a93': ['cabello'],  // Clobexpro Clobetasol 0.05%
  '417f2e58-5d4b-4d5e-9ffc-c0299a1e87f2': ['cabello'],  // Vichy Dercos Energizante Champú
  // Jabón de manos catalogado como Limpieza facial — el caso que originó todo
  // esto. Es un limpiador (tipo) DE MANOS (zona): con el modelo nuevo ya no hay
  // que elegir entre las dos cosas.
  '6cfe7393-865c-4af0-b1bf-5d90e7cd52de': ['manos'],  // Turmeric Lemon Kojic Acid Soap
  '106e6207-662c-451d-ac3c-5c8c1db73883': ['manos'],  // Sadoer Kojic Acid Hand Cream
  // 18-sep-2026: la dermatóloga retira el adapaleno y deja la cara con la
  // tretinoína 0.1%. El 0.025% se reasigna a MANOS Y ANTEBRAZOS. Hizo falta
  // el override porque '💊 Activos' solo abre cara y cuello. Antes de mover
  // PRODUCT_ZONAS se rellenaron con 'cara, cuello' las 9 aplicaciones (de 19)
  // que no traían zona explícita: sin eso, este cambio habría reescrito como
  // manos meses de uso que fue en cara.
  '70f8c5ee-c241-41d4-bfe4-2cf4d52a7577': ['manos'],  // Retin-A Tretinoína 0.025%
  // Confirmado por la usuaria: los usa en CUERPO pese a su categoría facial.
  '05f7037d-f73b-4ff8-9081-c64afb2c5cf2': ['cuerpo'],  // Retinol Overnight Lotion
  '50e32222-59b0-4b20-ad26-23b552f91239': ['cuerpo'],  // Salicylic Acid 2% Spray
};

// Aptitud efectiva = categoría ∪ zonas donde YA entrega estímulo, salvo que
// haya override explícito. La unión evita tener que listar producto por
// producto los que su categoría no describe bien: un producto siempre puede
// ir, como mínimo, donde la matriz dice que actúa.
function zonasAptasDe(p) {
  if (!p) return [];
  if (ZONAS_APTAS_OVERRIDE[p.id]) return ZONAS_APTAS_OVERRIDE[p.id].slice();
  const base = ZONAS_APTAS_POR_CATEGORIA[p.category] || [];
  const dosis = PRODUCT_ZONAS[p.id] || [];
  const set = new Set([].concat(base, dosis));
  return Object.keys(ZONAS).filter(z => set.has(z));
}
