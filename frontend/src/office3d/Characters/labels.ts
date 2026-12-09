/**
 * Etiquetas sobre os bonecos sem criar uma raiz React por etiqueta:
 * a cena escreve o ponto 3D de cada etiqueta e o LabelProjector move os
 * elementos da camada DOM a cada quadro.
 *
 * Sem importar three aqui: a camada DOM faz parte da interface, que carrega antes da cena.
 */

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** Ponto 3D (mundo) acima da cabeça de cada agente, e do BIDU com a chave "bidu". */
export const labelAnchors = new Map<string, Point3>();

/** Elementos DOM registrados pela camada de etiquetas. */
export const labelElements = new Map<string, HTMLElement>();

export function setLabelAnchor(id: string, x: number, y: number, z: number) {
  const p = labelAnchors.get(id);
  if (p) {
    p.x = x;
    p.y = y;
    p.z = z;
  } else {
    labelAnchors.set(id, { x, y, z });
  }
}
