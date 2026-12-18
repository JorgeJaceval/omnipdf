import { sanitizeReadableText } from './reader';

export interface GlossaryEntry {
  id: string;
  term: string;
  aliases: string[];
  domain: string;
  plainMeaning: string;
  analogy: string;
  source: 'builtin' | 'document';
}

export interface TermOccurrence {
  pageNumber: number;
  snippet: string;
}

export interface DocumentContextSummary {
  overviewSentences: string[];
  pageTerms: GlossaryEntry[];
  documentTerms: GlossaryEntry[];
}

export interface TextSegment {
  text: string;
  entry?: GlossaryEntry;
}

export interface TermLookupResult {
  cleanQuery: string;
  matchedEntry?: GlossaryEntry;
  occurrences: TermOccurrence[];
  wikipediaUrl: string;
  raeUrl: string;
}

type RawGlossarySeed = Omit<GlossaryEntry, 'source'>;

const BUILTIN_SEEDS: RawGlossarySeed[] = [
  {
    id: 'gpu',
    term: 'GPU',
    aliases: ['GPU', 'GPUs', 'tarjeta gráfica', 'procesador gráfico'],
    domain: 'Hardware',
    plainMeaning:
      'Chip especializado en hacer miles de cálculos simples al mismo tiempo, clave para gráficos e IA.',
    analogy:
      'Si la CPU es un chef experto cocinando un plato complejo, la GPU son 1.000 ayudantes picando verdura en paralelo.',
  },
  {
    id: 'cpu',
    term: 'CPU',
    aliases: ['CPU', 'CPUs', 'procesador central'],
    domain: 'Hardware',
    plainMeaning:
      'El cerebro general del computador: coordina el sistema y resuelve tareas paso a paso con rapidez.',
    analogy: 'Es el director de orquesta que decide qué toca cada parte y en qué orden.',
  },
  {
    id: 'vram',
    term: 'VRAM',
    aliases: ['VRAM'],
    domain: 'Hardware',
    plainMeaning:
      'Memoria ultrarrápida integrada dentro de la tarjeta gráfica para guardar imágenes o modelos de IA.',
    analogy: 'Es el mesón propio del taller gráfico: tener herramientas ahí evita ir a la bodega.',
  },
  {
    id: 'ram',
    term: 'RAM',
    aliases: ['RAM', 'memoria principal', 'memoria del PC'],
    domain: 'Hardware',
    plainMeaning:
      'Memoria de trabajo temporal del computador donde viven los programas abiertos mientras están en uso.',
    analogy:
      'Como tu escritorio de estudio: caben muchos papeles a mano, aunque se vacíe al apagar.',
  },
  {
    id: 'npu',
    term: 'NPU',
    aliases: ['NPU'],
    domain: 'Hardware',
    plainMeaning:
      'Chip pensado específicamente para ejecutar modelos de inteligencia artificial gastando poca batería.',
    analogy: 'Un motor eléctrico pequeño diseñado solo para ese trayecto diario sin recalentar.',
  },
  {
    id: 'pcie',
    term: 'PCIe',
    aliases: ['PCIe'],
    domain: 'Hardware',
    plainMeaning:
      'Autopista interna de la placa madre que conecta tarjetas gráficas y discos rápidos con el procesador.',
    analogy: 'El corredor de alta velocidad por donde viajan datos entre tarjetas dentro del PC.',
  },
  {
    id: 'cuda',
    term: 'CUDA',
    aliases: ['CUDA'],
    domain: 'Hardware e IA',
    plainMeaning:
      'Plataforma de Nvidia para que los programas aprovechen sus tarjetas gráficas en cálculos científicos o de IA.',
    analogy:
      'El idioma propio y herramientas de fábrica para darle órdenes directas a chips Nvidia.',
  },
  {
    id: 'rocm',
    term: 'ROCm',
    aliases: ['ROCm'],
    domain: 'Hardware e IA',
    plainMeaning:
      'Conjunto abierto de herramientas de AMD para ejecutar cómputo e IA sobre sus tarjetas Radeon.',
    analogy: 'El equivalente abierto de AMD para hablarle directo a sus tarjetas gráficas.',
  },
  {
    id: 'pytorch',
    term: 'PyTorch',
    aliases: ['PyTorch'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Biblioteca muy usada en investigación y programación para construir y entrenar redes neuronales.',
    analogy: 'Una caja de bloques de Lego matemáticos listos para armar y probar modelos de IA.',
  },
  {
    id: 'llm',
    term: 'LLM',
    aliases: ['LLM', 'LLMs', 'modelo de lenguaje'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Modelo de IA entrenado con enormes cantidades de texto para redactar, resumir, traducir y razonar.',
    analogy:
      'Un lector incansable que predice la palabra o idea más coherente según todo el contexto.',
  },
  {
    id: 'transformer',
    term: 'Transformer',
    aliases: ['Transformer', 'Transformers'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Arquitectura de IA que relaciona todas las partes de un texto o señal entre sí mediante «atención».',
    analogy: 'Leer una frase mirando a la vez palabras lejanas para no perder el hilo del sujeto.',
  },
  {
    id: 'token',
    term: 'Token',
    aliases: ['Token', 'Tokens', 'tókenes'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Pieza pequeña de texto (una palabra corta o sílaba) en que la IA divide lo que lee o responde.',
    analogy: 'Como contar por sílabas o fichas de Scrabble en vez de letras sueltas.',
  },
  {
    id: 'embedding',
    term: 'Embedding',
    aliases: ['Embedding', 'Embeddings'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Lista de números que representa el significado de un texto para medir qué tan parecidos son dos conceptos.',
    analogy: 'Coordenadas en un mapa donde ideas parecidas («perro» y «cachorro») quedan cerca.',
  },
  {
    id: 'rag',
    term: 'RAG',
    aliases: ['RAG'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Técnica donde la IA primero busca tus documentos y luego responde apoyándose en esos fragmentos.',
    analogy:
      'Rendir un examen con el libro abierto en la página exacta en vez de responder de memoria.',
  },
  {
    id: 'quantization',
    term: 'Cuantización',
    aliases: ['Cuantización', 'quantization'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Reducir la precisión numérica de un modelo de IA para que quepa en menos memoria y corra más rápido.',
    analogy:
      'Comprimir una foto pesada a JPG de buena calidad para enviarla sin perder lo esencial.',
  },
  {
    id: 'ai-agent',
    term: 'Agente de IA',
    aliases: ['Agente de IA', 'AgentCore', 'agentes de IA'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Sistema de IA que no solo responde texto, sino que usa herramientas, planifica pasos y verifica resultados.',
    analogy:
      'Pasar de pedir una receta escrita a tener un ayudante que busca ingredientes y cocina.',
  },
  {
    id: 'benchmark',
    term: 'Benchmark',
    aliases: ['Benchmark', 'Benchmarks'],
    domain: 'Ingeniería',
    plainMeaning:
      'Prueba estandarizada con reglas fijas usada para medir y comparar la velocidad o calidad entre sistemas.',
    analogy: 'Una pista cronometrada idéntica para comparar dos autos sin cambiar las curvas.',
  },
  {
    id: 'inference',
    term: 'Inferencia',
    aliases: ['Inferencia', 'inferencia de modelos'],
    domain: 'Inteligencia artificial',
    plainMeaning:
      'Entrenar es cuando el modelo aprende de datos; inferencia es usarlo luego para responder preguntas.',
    analogy: 'Entrenar equivale a estudiar la carrera; inferir es atender un caso ya titulado.',
  },
  {
    id: 'lean',
    term: 'Lean',
    aliases: ['Lean', 'Formal Conjectures'],
    domain: 'Matemáticas y verificación',
    plainMeaning:
      'Lenguaje y asistente de cómputo que comprueba paso a paso que una demostración matemática no tiene fallas lógicas.',
    analogy: 'Un árbitro estricto que exige citar la regla exacta antes de validar cada jugada.',
  },
  {
    id: 'riemann',
    term: 'Hipótesis de Riemann',
    aliases: ['Riemann', 'Hipótesis de Riemann', 'función zeta', 'ceros no triviales'],
    domain: 'Matemáticas',
    plainMeaning:
      'Problema abierto famoso de 1859 sobre dónde se anula una función ligada a cómo se reparten los números primos.',
    analogy:
      'Buscar la fórmula armónica oculta que explica con qué ritmo aparecen los números primos.',
  },
  {
    id: 'primes',
    term: 'Números primos',
    aliases: ['números primos', 'primos'],
    domain: 'Matemáticas',
    plainMeaning:
      'Números enteros mayores que 1 que solo se dividen de forma exacta por 1 y por sí mismos; sustentan el cifrado actual.',
    analogy:
      'Son los átomos indivisibles con los que se construye cualquier otro número multiplicando.',
  },
  {
    id: 'aws',
    term: 'AWS',
    aliases: ['AWS', 'Amazon Web Services'],
    domain: 'Nube',
    plainMeaning:
      'Plataforma de servicios en la nube de Amazon que arrienda servidores, bases de datos e IA por internet.',
    analogy:
      'En vez de comprar un generador eléctrico propio, te conectas a la red pagando lo que usas.',
  },
  {
    id: 'cloudwatch',
    term: 'CloudWatch',
    aliases: ['CloudWatch'],
    domain: 'Nube y auditoría',
    plainMeaning:
      'Herramientas de AWS que registran métricas de salud y un historial de qué acciones ocurrieron en una cuenta.',
    analogy:
      'Las cámaras y la bitácora del edificio que muestran quién entró y cómo funcionan los sistemas.',
  },
  {
    id: 'cloudtrail',
    term: 'CloudTrail',
    aliases: ['CloudTrail'],
    domain: 'Nube y auditoría',
    plainMeaning:
      'Servicio de auditoría de AWS que registra acciones realizadas en la cuenta, quién las hizo y cuándo.',
    analogy: 'La bitácora del edificio: deja constancia de quién hizo qué y cuándo.',
  },
  {
    id: 'bsp',
    term: 'Árbol BSP',
    aliases: ['BSP', 'partición binaria del espacio'],
    domain: 'Gráficos y algoritmos',
    plainMeaning:
      'Estructura geométrica que divide un mapa 3D con líneas rectas para saber rápidamente qué muros tapan a otros.',
    analogy:
      'Ordenar naipes de adelante hacia atrás para no pintar cartas que ya quedan ocultas detrás.',
  },
  {
    id: 'sqlite',
    term: 'SQLite',
    aliases: ['SQLite'],
    domain: 'Bases de datos',
    plainMeaning:
      'Base de datos ligera guardada en un solo archivo dentro de la aplicación, sin necesitar un servidor aparte.',
    analogy:
      'Un archivador ordenado en tu propio escritorio en vez de pedir expedientes a otro edificio.',
  },
  {
    id: 'sql',
    term: 'SQL',
    aliases: ['SQL'],
    domain: 'Bases de datos',
    plainMeaning:
      'Lenguaje usado para consultar y modificar datos organizados en bases de datos relacionales.',
    analogy: 'Instrucciones para pedirle a un archivador qué registros buscar o cambiar.',
  },
  {
    id: 'fts5',
    term: 'FTS5',
    aliases: ['FTS5'],
    domain: 'Bases de datos',
    plainMeaning:
      'Motor de búsqueda rápida de SQLite que indexa palabras completas dentro de muchos documentos a la vez.',
    analogy:
      'El índice alfabético al final de una enciclopedia para hallar en qué página sale una palabra.',
  },
  {
    id: 'wal',
    term: 'WAL',
    aliases: ['WAL', 'Write-Ahead Logging'],
    domain: 'Bases de datos',
    plainMeaning:
      'Modo de SQLite que anota cambios en un registro paralelo para poder leer y escribir al mismo tiempo sin bloqueos.',
    analogy:
      'Anotar pedidos en una libreta antes de pasarlos en limpio al libro mayor para no frenar la fila.',
  },
  {
    id: 'postgresql',
    term: 'PostgreSQL',
    aliases: ['PostgreSQL', 'Postgres'],
    domain: 'Bases de datos',
    plainMeaning:
      'Base de datos relacional muy robusta usada en aplicaciones web y empresas para guardar datos críticos.',
    analogy: 'Un almacén industrial con inventario estricto y controles contra errores.',
  },
  {
    id: 'duckdb',
    term: 'DuckDB',
    aliases: ['DuckDB'],
    domain: 'Ciencia de datos',
    plainMeaning:
      'Base de datos rápida pensada para analizar millones de filas de datos locales en segundos.',
    analogy: 'Una hoja de cálculo supercargada capaz de resumir gigabytes sin servidor.',
  },
  {
    id: 'ocr',
    term: 'OCR',
    aliases: ['OCR'],
    domain: 'Procesamiento de documentos',
    plainMeaning:
      'Reconocimiento óptico de caracteres: convierte una imagen o página escaneada en texto real que se puede buscar.',
    analogy: 'Leer una fotografía de un libro y transcribir sus palabras a un documento editable.',
  },
  {
    id: 'mcp',
    term: 'MCP',
    aliases: ['MCP', 'Model Context Protocol'],
    domain: 'Integración de IA',
    plainMeaning:
      'Protocolo estándar abierto para conectar asistentes de IA con herramientas, archivos o aplicaciones externas.',
    analogy:
      'Como el cable USB-C: un enchufe único para que distintas IA usen herramientas sin adaptadores raros.',
  },
  {
    id: 'api',
    term: 'API',
    aliases: ['API', 'APIs'],
    domain: 'Desarrollo de software',
    plainMeaning:
      'Conjunto de reglas y direcciones que permite que dos programas conversen e intercambien datos de forma ordenada.',
    analogy:
      'La carta del restaurante: tú pides un plato con nombre claro sin entrar a ver cómo funciona la cocina.',
  },
  {
    id: 'rest',
    term: 'REST',
    aliases: ['REST'],
    domain: 'Desarrollo de software',
    plainMeaning:
      'Estilo de arquitectura para diseñar servicios web que exponen recursos mediante operaciones HTTP.',
    analogy: 'Una convención para organizar las operaciones disponibles en un servicio web.',
  },
  {
    id: 'openapi',
    term: 'OpenAPI',
    aliases: ['OpenAPI'],
    domain: 'Desarrollo de software',
    plainMeaning:
      'Especificación para describir una API HTTP y sus operaciones de forma legible por personas y herramientas.',
    analogy: 'El plano que explica qué ofrece cada operación de un servicio web.',
  },
  {
    id: 'pwa',
    term: 'PWA',
    aliases: ['PWA'],
    domain: 'Web y móvil',
    plainMeaning:
      'Aplicación web progresiva que se puede instalar en el celular o PC y funciona rápido incluso sin buena conexión.',
    analogy: 'Una página web que se comporta casi como una app instalada desde la tienda.',
  },
  {
    id: 'xss',
    term: 'XSS',
    aliases: ['XSS'],
    domain: 'Seguridad defensiva',
    plainMeaning:
      'Fallo de seguridad donde un texto malicioso logra colar código JavaScript ejecutable dentro de una página web.',
    analogy: 'Dejar que una carta escrita por un desconocido dé órdenes directas dentro del banco.',
  },
  {
    id: 'ssrf',
    term: 'SSRF',
    aliases: ['SSRF'],
    domain: 'Seguridad defensiva',
    plainMeaning:
      'Ataque en el que un usuario engaña al servidor para que consulte direcciones internas o privadas por su cuenta.',
    analogy:
      'Pedirle al mensajero de una empresa que abra puertas internas usando su propia llave.',
  },
  {
    id: 'cors',
    term: 'CORS',
    aliases: ['CORS'],
    domain: 'Seguridad web',
    plainMeaning:
      'Reglas de seguridad del navegador que deciden qué sitios externos tienen permiso para leer respuestas de un servidor.',
    analogy:
      'El portero del edificio confirmando qué visitantes externos pueden retirar información.',
  },
  {
    id: 'latency',
    term: 'Latencia',
    aliases: ['latencia'],
    domain: 'Rendimiento',
    plainMeaning:
      'Latencia es cuánto tarda en llegar una respuesta; throughput es cuánto volumen total pasa en un segundo.',
    analogy:
      'Latencia es lo rápido que viaja un camión; throughput es cuántos camiones caben en la carretera.',
  },
  {
    id: 'throughput',
    term: 'Throughput',
    aliases: ['throughput'],
    domain: 'Rendimiento',
    plainMeaning:
      'Cantidad de datos u operaciones que un sistema procesa durante un período, por ejemplo, solicitudes por segundo.',
    analogy:
      'Cuántos camiones pasan por una carretera en una hora, sin medir cuánto tarda cada uno.',
  },
  {
    id: 'mesh',
    term: 'Malla (Resolución espacial)',
    aliases: ['malla'],
    domain: 'Meteorología y simulación',
    plainMeaning:
      'Cuadrícula de puntos sobre el mapa donde un modelo calcula clima; una malla fina ve detalles pequeños como el ojo de un ciclón.',
    analogy:
      'Ver una foto en baja o alta resolución: con pocos píxeles los detalles extremos se suavizan.',
  },
  {
    id: 'weathernext',
    term: 'WeatherNext',
    aliases: ['WeatherNext'],
    domain: 'Meteorología',
    plainMeaning:
      'Familia de modelos de Google DeepMind que genera pronósticos meteorológicos a partir de datos atmosféricos.',
    analogy: 'Un sistema que usa observaciones del clima para estimar cómo evolucionará el tiempo.',
  },
  {
    id: 'nudging',
    term: 'Nudging',
    aliases: ['nudging'],
    domain: 'Meteorología y simulación',
    plainMeaning:
      'Técnica que ajusta gradualmente una simulación para acercarla a observaciones o datos de referencia.',
    analogy: 'Corregir suavemente el rumbo de un modelo para que siga mediciones reales.',
  },
  {
    id: 'bcachefs',
    term: 'Bcachefs',
    aliases: ['Bcachefs'],
    domain: 'Sistemas y Linux',
    plainMeaning:
      'Sistema de archivos moderno para Linux diseñado para almacenar datos con copias de verificación y caché rápida.',
    analogy: 'Un archivador inteligente que verifica que ninguna hoja se haya dañado al guardarla.',
  },
  {
    id: 'reflow',
    term: 'Modo Reflow (Texto cómodo)',
    aliases: ['reflow', 'Texto cómodo'],
    domain: 'Lectura digital',
    plainMeaning:
      'Reorganiza el texto fijo de un PDF en párrafos adaptables al ancho de tu pantalla y tamaño de letra.',
    analogy:
      'Pasar un diario impreso en hojas enormes al formato fluido de un libro electrónico en el celular.',
  },
  {
    id: 'backlink',
    term: 'Backlink',
    aliases: ['backlink', 'backlinks', 'bidireccionales'],
    domain: 'Gestión de conocimiento',
    plainMeaning:
      'Enlace de doble vía: cuando una nota apunta a un PDF, el PDF también te muestra qué notas lo citan.',
    analogy:
      'Una tarjeta en la biblioteca que además dice en qué cuadernos tuyos anotaste ideas sobre ese libro.',
  },
  {
    id: 'markdown',
    term: 'Markdown',
    aliases: ['Markdown'],
    domain: 'Escritura digital',
    plainMeaning:
      'Formato de texto plano con marcas simples (como # o *) para escribir títulos, listas y enlaces sin complicaciones.',
    analogy:
      'Anotar símbolos simples con lápiz para indicar qué es título o viñeta sin usar procesadores pesados.',
  },
  {
    id: 'hash',
    term: 'Hash SHA-256',
    aliases: ['SHA-256', 'sha256'],
    domain: 'Integridad y seguridad',
    plainMeaning:
      'Huella digital única generada a partir de un archivo; si cambia un solo bit, el código cambia por completo.',
    analogy:
      'Un sello matemático imposible de falsificar que confirma que el archivo es idéntico al original.',
  },
  {
    id: 'hash-function',
    term: 'Función hash',
    aliases: ['hash'],
    domain: 'Informática',
    plainMeaning:
      'Función que convierte datos de cualquier tamaño en un valor de longitud fija; no garantiza por sí sola que no haya colisiones.',
    analogy:
      'Una máquina que resume entradas en códigos de tamaño fijo, aunque entradas distintas podrían compartir código.',
  },
  {
    id: 'cache',
    term: 'Caché',
    aliases: ['caché', 'cache'],
    domain: 'Sistemas',
    plainMeaning:
      'Copia temporal rápida de datos consultados con frecuencia para evitar volver a calcularlos o descargarlos.',
    analogy: 'Dejar la botella de agua sobre la mesa para no caminar hasta la cocina cada sorbo.',
  },
  {
    id: 'docker',
    term: 'Docker',
    aliases: ['Docker'],
    domain: 'Infraestructura',
    plainMeaning:
      'Empaqueta un programa junto con todo lo que necesita para funcionar igual en cualquier computador o servidor.',
    analogy:
      'Un contenedor marítimo estándar que se mueve de barco a camión sin reempacar la carga.',
  },
  {
    id: 'kubernetes',
    term: 'Kubernetes',
    aliases: ['Kubernetes', 'K8s'],
    domain: 'Infraestructura',
    plainMeaning:
      'Plataforma que automatiza el despliegue, escalado y recuperación de aplicaciones organizadas en contenedores.',
    analogy: 'Un coordinador que decide dónde ejecutar cada contenedor y lo repone si falla.',
  },
  {
    id: 'container',
    term: 'Contenedor de software',
    aliases: ['contenedor', 'contenedores'],
    domain: 'Infraestructura',
    plainMeaning:
      'Entorno aislado que agrupa una aplicación y sus dependencias para ejecutarla de forma consistente.',
    analogy: 'Una caja preparada con todo lo necesario para ejecutar una aplicación.',
  },
  {
    id: 'sse',
    term: 'SSE',
    aliases: ['SSE', 'Server-Sent Events'],
    domain: 'Protocolos web',
    plainMeaning:
      'Mecanismo HTTP para que un servidor envíe respuestas o avances en tiempo real hacia el cliente conforme se generan.',
    analogy:
      'Dejar el teléfono abierto para recibir actualizaciones al instante en lugar de llamar cada minuto.',
  },
  {
    id: 'json-rpc',
    term: 'JSON-RPC',
    aliases: ['JSON-RPC'],
    domain: 'Protocolos web',
    plainMeaning:
      'Formato de mensajes para pedir que otro programa ejecute un método y devuelva un resultado usando JSON.',
    analogy: 'Un formulario uniforme para pedir una operación y recibir su respuesta.',
  },
  {
    id: 'streamable-http',
    term: 'Streamable HTTP',
    aliases: ['Streamable HTTP', 'streamable-http'],
    domain: 'Protocolos web',
    plainMeaning:
      'Transporte basado en HTTP que permite intercambiar mensajes y, cuando hace falta, recibir respuestas en flujo.',
    analogy: 'Un canal de entrega que usa HTTP y puede traer la respuesta por partes.',
  },
  {
    id: 'encryption',
    term: 'Cifrado',
    aliases: ['cifrado', 'cifradas'],
    domain: 'Seguridad',
    plainMeaning:
      'Transforma información legible en código indescifrable salvo para quien posee la clave autorizada.',
    analogy: 'Enviar un sobre blindado que solo se abre con la llave del destinatario.',
  },
  {
    id: 'tls',
    term: 'TLS',
    aliases: ['TLS'],
    domain: 'Seguridad web',
    plainMeaning:
      'Protocolo que protege la comunicación entre dos sistemas mediante cifrado, autenticación e integridad.',
    analogy:
      'Un canal protegido que permite verificar con quién hablas y resguarda los datos durante el trayecto.',
  },
  {
    id: 'linux',
    term: 'Linux y Kernel',
    aliases: ['Linux', 'kernel'],
    domain: 'Sistemas operativos',
    plainMeaning:
      'Sistema operativo abierto cuyo núcleo (kernel) reparte memoria, disco y procesador entre todos los programas.',
    analogy:
      'La torre de control y mantenimiento central que hace funcionar servidores, celulares y PCs.',
  },
];

const BUILTIN_ENTRIES: GlossaryEntry[] = BUILTIN_SEEDS.map((seed) => ({
  ...seed,
  source: 'builtin',
}));

function isWordChar(ch: string): boolean {
  return /[\p{L}\p{N}_-]/u.test(ch);
}

function findAliasIndex(haystackLower: string, needleLower: string): number {
  if (needleLower.length === 0) {
    return -1;
  }
  let pos = haystackLower.indexOf(needleLower);
  while (pos !== -1) {
    const before = pos > 0 ? (haystackLower[pos - 1] ?? '') : '';
    const afterIndex = pos + needleLower.length;
    const after = afterIndex < haystackLower.length ? (haystackLower[afterIndex] ?? '') : '';
    const leftOk = before.length === 0 || !isWordChar(before);
    const rightOk = after.length === 0 || !isWordChar(after);
    if (leftOk && rightOk) {
      return pos;
    }
    pos = haystackLower.indexOf(needleLower, pos + 1);
  }
  return -1;
}

function matchesEntry(haystackLower: string, entry: GlossaryEntry): boolean {
  return entry.aliases.some((alias) => findAliasIndex(haystackLower, alias.toLowerCase()) !== -1);
}

/**
 * Crea la entrada `doc-<sigla>` del documento. Si la entrada integrada describe el mismo concepto
 * (la sigla coincide con su term o alias y la expansión del documento menciona otro término de esa
 * entrada), añade su explicación sencilla y su analogía. Si solo coincide la sigla, es otro
 * significado y la entrada se mantiene genérica.
 */
function buildDocumentEntry(
  acronym: string,
  expansion: string,
  plainMeaning: string,
  genericAnalogy: string,
): GlossaryEntry {
  const acronymLower = acronym.toLowerCase();
  const expansionLower = expansion.toLowerCase();
  const builtin = BUILTIN_ENTRIES.find((candidate) => {
    const keys = [candidate.term, ...candidate.aliases].map((key) => key.toLowerCase());
    return (
      keys.includes(acronymLower) &&
      keys.some((key) => key !== acronymLower && findAliasIndex(expansionLower, key) !== -1)
    );
  });

  return {
    id: `doc-${acronymLower}`,
    term: acronym,
    aliases: [acronym, expansion],
    domain: 'Definido en este PDF',
    plainMeaning: builtin ? `${plainMeaning} En simple: ${builtin.plainMeaning}` : plainMeaning,
    analogy: builtin ? builtin.analogy : genericAnalogy,
    source: 'document',
  };
}

/**
 * Extracts plain-language definitions embedded inline in a PDF, e.g.:
 * "procesador gráfico (GPU)" or "árbol BSP, sigla en inglés de partición binaria del espacio".
 */
export function extractInlineDefinitions(rawText: string): GlossaryEntry[] {
  const cleaned = sanitizeReadableText(rawText).slice(0, 120_000).replace(/\r\n?/g, '\n');
  if (cleaned.trim().length === 0) {
    return [];
  }

  const found = new Map<string, GlossaryEntry>();
  const lines = cleaned.split('\n');

  const parentheticalAcronymRegex =
    /\b([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9\s-]{3,55})\s+\(([A-ZÁÉÍÓÚÑ0-9]{2,12})\)/g;
  const siglaInlineRegex =
    /\b([A-ZÁÉÍÓÚÑ0-9]{2,12}),\s*siglas?(?:\s+en\s+[\p{L}\p{N}_]+)?\s+de\s+([^.,;\n]{4,70})/giu;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (
      line.length === 0 ||
      line.length > 360 ||
      (!line.includes('(') && !line.toLowerCase().includes('sigla'))
    ) {
      continue;
    }

    let match: RegExpExecArray | null;
    parentheticalAcronymRegex.lastIndex = 0;
    while ((match = parentheticalAcronymRegex.exec(line)) !== null) {
      const expansion = match[1]?.trim() ?? '';
      const acronym = match[2]?.trim() ?? '';
      if (!/[A-ZÁÉÍÓÚÑ]{2}/.test(acronym) || expansion.length < 4) {
        continue;
      }
      const key = acronym.toLowerCase();
      if (!found.has(key)) {
        found.set(
          key,
          buildDocumentEntry(
            acronym,
            expansion,
            `En este texto aparece explicado como: «${expansion}».`,
            'Sigla definida explícitamente en el documento para abreviar este concepto.',
          ),
        );
      }
      if (found.size >= 16) {
        break;
      }
    }

    siglaInlineRegex.lastIndex = 0;
    while ((match = siglaInlineRegex.exec(line)) !== null) {
      const acronym = match[1]?.trim() ?? '';
      const expansion = match[2]?.trim() ?? '';
      if (!/[A-ZÁÉÍÓÚÑ]{2}/.test(acronym) || expansion.length < 4) {
        continue;
      }
      const key = acronym.toLowerCase();
      if (!found.has(key)) {
        found.set(
          key,
          buildDocumentEntry(
            acronym,
            expansion,
            `En este texto significa: «${expansion}».`,
            'Concepto técnico abreviado dentro de la lectura.',
          ),
        );
      }
      if (found.size >= 16) {
        break;
      }
    }

    if (found.size >= 16) {
      break;
    }
  }

  return Array.from(found.values());
}

function mergeGlossaryCatalog(inlineEntries: GlossaryEntry[]): GlossaryEntry[] {
  const byTermLower = new Map<string, GlossaryEntry>();
  const seenKeys = new Set<string>();
  const inlineAliases = new Set(
    inlineEntries.flatMap((entry) =>
      [entry.term, ...entry.aliases].map((key) => key.toLowerCase()),
    ),
  );
  for (const entry of BUILTIN_ENTRIES) {
    if ([entry.term, ...entry.aliases].some((key) => inlineAliases.has(key.toLowerCase()))) {
      continue;
    }
    byTermLower.set(entry.term.toLowerCase(), entry);
    seenKeys.add(entry.term.toLowerCase());
    for (const alias of entry.aliases) {
      seenKeys.add(alias.toLowerCase());
    }
  }
  for (const inline of inlineEntries) {
    const key = inline.term.toLowerCase();
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      byTermLower.set(key, inline);
    }
  }
  return Array.from(byTermLower.values());
}

function buildPageOverview(rawPageText: string): string[] {
  const cleaned = sanitizeReadableText(rawPageText).replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) {
    return [];
  }

  const parts = cleaned
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24 && !/^https?:\/\//i.test(s));

  const picked = (parts.length > 0 ? parts : [cleaned]).slice(0, 3);
  return picked.map((sentence) =>
    sentence.length > 210 ? `${sentence.slice(0, 209).trimEnd()}…` : sentence,
  );
}

/** Builds a context brief (summary + detected jargon in simple Spanish) for the active page & doc. */
export function extractDocumentContext(pageText: string, fullText: string): DocumentContextSummary {
  const safePageText = sanitizeReadableText(pageText);
  const safeFullText = sanitizeReadableText(fullText || pageText);
  const inlineEntries = extractInlineDefinitions(safeFullText);
  const catalog = mergeGlossaryCatalog(inlineEntries);

  const pageLower = safePageText.toLowerCase();
  const fullLower = safeFullText.toLowerCase();

  const pageTerms = catalog.filter((entry) => matchesEntry(pageLower, entry)).slice(0, 12);
  const pageIds = new Set(pageTerms.map((t) => t.id));
  const documentTerms = catalog
    .filter((entry) => !pageIds.has(entry.id) && matchesEntry(fullLower, entry))
    .slice(0, 20);

  return {
    overviewSentences: buildPageOverview(safePageText),
    pageTerms,
    documentTerms: [...pageTerms, ...documentTerms].slice(0, 20),
  };
}

/** Searches a term against the glossary and returns safe occurrences & Wikipedia/RAE links. */
export function lookupTerm(
  rawQuery: string,
  documentEntries: GlossaryEntry[],
  pages: Array<{ pageNumber: number; text: string }>,
): TermLookupResult {
  let cleanQuery = '';
  for (const codePoint of sanitizeReadableText(rawQuery).replace(/\s+/g, ' ').trim()) {
    if (cleanQuery.length + codePoint.length > 80) break;
    cleanQuery += codePoint;
  }
  const catalog = mergeGlossaryCatalog(documentEntries);

  if (cleanQuery.length === 0) {
    return {
      cleanQuery: '',
      occurrences: [],
      wikipediaUrl: 'https://es.wikipedia.org/',
      raeUrl: 'https://dle.rae.es/',
    };
  }

  const queryLower = cleanQuery.toLowerCase();
  const matchedEntry =
    documentEntries.find(
      (entry) =>
        entry.source === 'document' &&
        (entry.term.toLowerCase() === queryLower ||
          entry.aliases.some((alias) => alias.toLowerCase() === queryLower)),
    ) ??
    catalog.find(
      (entry) =>
        entry.term.toLowerCase() === queryLower ||
        entry.aliases.some((alias) => alias.toLowerCase() === queryLower),
    );

  const occurrences: TermOccurrence[] = [];
  for (const page of pages) {
    if (occurrences.length >= 8) {
      break;
    }
    const cleanPageText = sanitizeReadableText(page.text).replace(/\s+/g, ' ').trim();
    if (!cleanPageText) {
      continue;
    }
    const idx = findAliasIndex(cleanPageText.toLowerCase(), queryLower);
    if (idx !== -1) {
      const start = Math.max(0, idx - 48);
      const end = Math.min(cleanPageText.length, idx + cleanQuery.length + 72);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < cleanPageText.length ? '…' : '';
      occurrences.push({
        pageNumber: page.pageNumber,
        snippet: `${prefix}${cleanPageText.slice(start, end).trim()}${suffix}`,
      });
    }
  }

  const topicForUrl = cleanQuery.replace(/:/g, ' ').trim() || 'Lectura';
  const safeEncode = (value: string) =>
    encodeURIComponent(
      value.replace(
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
        '\uFFFD',
      ),
    );
  const wikipediaUrl = `https://es.wikipedia.org/wiki/${safeEncode(
    topicForUrl.replace(/\s+/g, '_'),
  )}`;
  const raeUrl = `https://dle.rae.es/${safeEncode(topicForUrl.toLowerCase())}`;

  return {
    cleanQuery,
    ...(matchedEntry ? { matchedEntry } : {}),
    occurrences,
    wikipediaUrl,
    raeUrl,
  };
}

/**
 * Splits a plain paragraph into safe non-overlapping text/term segments without injecting HTML.
 * Runs linearly over matched alias positions.
 */
export function segmentTextWithGlossary(text: string, entries: GlossaryEntry[]): TextSegment[] {
  if (entries.length === 0 || text.length === 0) {
    return [{ text }];
  }

  const aliasPairs: Array<{ aliasLower: string; entry: GlossaryEntry }> = [];
  for (const entry of entries) {
    for (const alias of entry.aliases) {
      if (alias.length >= 2) {
        aliasPairs.push({ aliasLower: alias.toLowerCase(), entry });
      }
    }
  }
  aliasPairs.sort((a, b) => b.aliasLower.length - a.aliasLower.length);

  const textLower = text.toLowerCase();
  const spans: Array<{ start: number; end: number; entry: GlossaryEntry }> = [];

  for (const { aliasLower, entry } of aliasPairs) {
    const idx = findAliasIndex(textLower, aliasLower);
    if (idx === -1) {
      continue;
    }
    const end = idx + aliasLower.length;
    const overlaps = spans.some((s) => idx < s.end && end > s.start);
    if (!overlaps) {
      spans.push({ start: idx, end, entry });
    }
    if (spans.length >= 12) {
      break;
    }
  }

  if (spans.length === 0) {
    return [{ text }];
  }

  spans.sort((a, b) => a.start - b.start);

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) {
      segments.push({ text: text.slice(cursor, span.start) });
    }
    segments.push({ text: text.slice(span.start, span.end), entry: span.entry });
    cursor = span.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }

  return segments;
}
