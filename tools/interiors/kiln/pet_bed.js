// A round bolstered pet bed: a padded rim round a soft cushion.
const meta = { name: 'Pet bed' };
async function build() {
  const root = createRoot('PetBed');
  const shell = gameMaterial('#8c7a68', { roughness: 0.95, flatShading: false, name: 'Fleece' });
  const pad = gameMaterial('#d9cbb6', { roughness: 0.98, flatShading: false, name: 'Sherpa' });
  createPart('Base', cylinderGeo(0.36, 0.36, 0.05, 32), shell, { position: [0, 0.025, 0], parent: root });
  createPart('Rim', torusGeo(0.3, 0.075, 16, 40), shell, { position: [0, 0.1, 0], rotation: [90, 0, 0], parent: root });
  createPart('Cushion', cylinderGeo(0.26, 0.27, 0.07, 32), pad, { position: [0, 0.075, 0], parent: root });
  return root;
}
