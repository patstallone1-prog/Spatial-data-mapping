// A front-loading tumble dryer: white enamel case, a round dark door, a control strip. Front +z.
const meta = { name: 'Clothes dryer' };
async function build() {
  const root = createRoot('Dryer');
  const enamel = gameMaterial('#eeeeea', { roughness: 0.35, flatShading: false, name: 'Enamel' });
  const dark = gameMaterial('#2d3236', { roughness: 0.3, name: 'Smoke' });
  const chrome = gameMaterial('#c4c9cc', { metalness: 0.85, roughness: 0.3, name: 'Trim' });
  createPart('Case', await roundedBoxGeo(0.6, 0.85, 0.6, 0.02), enamel, { position: [0, 0.425, 0], parent: root });
  createPart('Panel', await roundedBoxGeo(0.56, 0.1, 0.02, 0.006), gameMaterial('#d8d9d4', { roughness: 0.4, name: 'Panel' }), { position: [0, 0.77, 0.305], parent: root });
  createPart('Dial', cylinderGeo(0.03, 0.03, 0.025, 24), chrome, { position: [0.19, 0.77, 0.32], rotation: [90, 0, 0], parent: root });
  createPart('Display', boxGeo(0.12, 0.035, 0.006), dark, { position: [-0.12, 0.77, 0.317], parent: root });
  createPart('DoorRing', torusGeo(0.18, 0.02, 16, 48), chrome, { position: [0, 0.4, 0.31], parent: root });
  createPart('Door', cylinderGeo(0.17, 0.17, 0.02, 48), dark, { position: [0, 0.4, 0.305], rotation: [90, 0, 0], parent: root });
  createPart('Filter', boxGeo(0.4, 0.05, 0.006), gameMaterial('#cfd0cb', { roughness: 0.5, name: 'Kick' }), { position: [0, 0.07, 0.302], parent: root });
  return root;
}
