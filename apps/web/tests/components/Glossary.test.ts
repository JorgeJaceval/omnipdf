import { describe, expect, it } from 'vitest';
import { extractDocumentContext, lookupTerm, type GlossaryEntry } from '../../src/lib/glossary';

const sampleText =
  '\u{1F600} consulta Kubernetes, Docker y contenedor. CloudTrail y CloudWatch; REST y OpenAPI.';
const pages = [{ pageNumber: 1, text: sampleText }];

describe('glosario local', () => {
  it('trunca sin separar emojis y tolera sustitutos UTF-16 sueltos al crear enlaces', () => {
    const result = lookupTerm(`${'a'.repeat(78)}\u{1F600}z`, [], pages);
    expect(Array.from(result.cleanQuery)).toHaveLength(79);
    expect(result.cleanQuery.endsWith('\u{1F600}')).toBe(true);
    expect(result.cleanQuery.length).toBe(80);
    expect(() => lookupTerm('\uD800', [], pages)).not.toThrow();
    expect(() => lookupTerm('\uDC00', [], pages)).not.toThrow();
    expect(new URL(result.wikipediaUrl).host).toBe('es.wikipedia.org');
    expect(new URL(result.raeUrl).host).toBe('dle.rae.es');
    const boundaryQuery = lookupTerm(`${'a'.repeat(79)}\u{1F600}z`, [], pages);
    expect(boundaryQuery.cleanQuery).toBe('a'.repeat(79));
    expect(boundaryQuery.cleanQuery.length).toBe(79);
  });

  it('mantiene conceptos relacionados distintos y evita coincidencias parciales ambiguas', () => {
    const { documentTerms } = extractDocumentContext(sampleText, sampleText);
    expect(documentTerms.map(({ term }) => term)).toEqual(
      expect.arrayContaining([
        'Kubernetes',
        'Docker',
        'Contenedor de software',
        'CloudTrail',
        'CloudWatch',
        'REST',
        'OpenAPI',
      ]),
    );
    expect(lookupTerm('programa', [], pages).matchedEntry).toBeUndefined();
    expect(lookupTerm('REST', [], pages).matchedEntry?.id).toBe('rest');
    expect(lookupTerm('OpenAPI', [], pages).matchedEntry?.id).toBe('openapi');
    expect(lookupTerm('API', [], [{ pageNumber: 1, text: 'OpenAPI' }]).occurrences).toHaveLength(0);
    expect(lookupTerm('Docker', [], pages).matchedEntry?.id).toBe('docker');
    expect(lookupTerm('Kubernetes', [], pages).matchedEntry?.id).toBe('kubernetes');
    expect(lookupTerm('hash', [], pages).matchedEntry?.id).toBe('hash-function');
    expect(lookupTerm('SHA-256', [], pages).matchedEntry?.id).toBe('hash');
    expect(lookupTerm('TLS', [], pages).matchedEntry?.id).toBe('tls');
    expect(lookupTerm('VRAMShare', [], pages).matchedEntry).toBeUndefined();
    expect(lookupTerm('escenarios', [], pages).matchedEntry).toBeUndefined();
    expect(lookupTerm('WeatherNext', [], pages).matchedEntry?.id).toBe('weathernext');
  });

  it('prioriza la definición explícita del documento', () => {
    const documentEntry: GlossaryEntry = {
      id: 'doc-api',
      term: 'API',
      aliases: ['API'],
      domain: 'Definido en este PDF',
      plainMeaning: 'En este documento API significa acceso privado integrado.',
      analogy: 'Definición de esta lectura.',
      source: 'document',
    };
    expect(lookupTerm('API', [documentEntry], []).matchedEntry).toEqual(documentEntry);
    const inline = extractDocumentContext(
      'El procesador gráfico (GPU) acelera cálculos.',
      'El procesador gráfico (GPU) acelera cálculos.',
    );
    expect(inline.pageTerms.find(({ id }) => id === 'doc-gpu')?.plainMeaning).toContain(
      'procesador gráfico',
    );
  });

  it('enriquece la definición del documento con la explicación y analogía integradas', () => {
    const text = 'El procesador gráfico (GPU) acelera cálculos.';
    const { pageTerms, documentTerms } = extractDocumentContext(text, text);
    const gpuDoc = pageTerms.find(({ id }) => id === 'doc-gpu');
    expect(gpuDoc?.source).toBe('document');
    expect(gpuDoc?.plainMeaning.startsWith('En este texto aparece explicado como: «')).toBe(true);
    expect(gpuDoc?.plainMeaning).toContain('procesador gráfico');
    expect(gpuDoc?.plainMeaning).toContain(
      'Chip especializado en hacer miles de cálculos simples al mismo tiempo',
    );
    expect(gpuDoc?.analogy).toBe(
      'Si la CPU es un chef experto cocinando un plato complejo, la GPU son 1.000 ayudantes picando verdura en paralelo.',
    );
    expect(pageTerms.some(({ id }) => id === 'gpu')).toBe(false);
    expect(documentTerms.some(({ id }) => id === 'gpu')).toBe(false);
  });

  it('mantiene la definición genérica del documento cuando la sigla integrada tiene otro significado', () => {
    const text = 'La placa de soporte (BSP) arranca el equipo.';
    const { pageTerms } = extractDocumentContext(text, text);
    const bspDoc = pageTerms.find(({ id }) => id === 'doc-bsp');
    expect(bspDoc?.plainMeaning).toBe(
      'En este texto aparece explicado como: «La placa de soporte».',
    );
    expect(bspDoc?.analogy).toBe(
      'Sigla definida explícitamente en el documento para abreviar este concepto.',
    );
  });

  it('enriquece las siglas definidas con "sigla en inglés de" cuando describen el mismo concepto', () => {
    const text = 'Usamos el árbol BSP, sigla en inglés de partición binaria del espacio.';
    const { pageTerms } = extractDocumentContext(text, text);
    const bspDoc = pageTerms.find(({ id }) => id === 'doc-bsp');
    expect(bspDoc?.plainMeaning).toContain('En este texto significa: «partición binaria');
    expect(bspDoc?.plainMeaning).toContain('Estructura geométrica que divide un mapa 3D');
  });

  it('lookupTerm devuelve la entrada enriquecida del documento para la sigla', () => {
    const text = 'El procesador gráfico (GPU) acelera cálculos.';
    const { documentTerms } = extractDocumentContext(text, text);
    const result = lookupTerm('GPU', documentTerms, [{ pageNumber: 1, text }]);
    expect(result.matchedEntry?.id).toBe('doc-gpu');
    expect(result.matchedEntry?.plainMeaning).toContain(
      'Chip especializado en hacer miles de cálculos simples',
    );
  });
});
