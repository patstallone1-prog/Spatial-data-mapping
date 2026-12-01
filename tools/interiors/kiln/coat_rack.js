// A bentwood coat stand: a turned pole on four splayed feet, eight hooks at the top.
const meta = { name: 'Coat stand' };
async function build() {
  const root = createRoot('CoatStand');
  const wood = gameMaterial('#5a3b26', { roughness: 0.55, flatShading: false, name: 'StainedBeech' });
  createPart('Pole', cylinderGeo(0.022, 0.028, 1.75, 16), wood, { position: [0, 0.9, 0], parent: root });
  createPart('Finial', sphereGeo(0.035, 16, 10), wood, { position: [0, 1.8, 0], parent: root });
  for (let i = 0; i < 4; i += 1) {
    const a = i * 90 + 45;
    createPart('Foot', cylinderGeo(0.014, 0.018, 0.38, 10), wood, { position: [Math.sin(a * Math.PI / 180) * 0.16, 0.09, Math.cos(a * Math.PI / 180) * 0.16], rotation: [Math.cos(a * Math.PI / 180) * 62, 0, -Math.sin(a * Math.PI / 180) * 62], parent: root });
  }
  for (let i = 0; i < 8; i += 1) {
    const a = i * 45, high = i % 2 === 0, y = high ? 1.68 : 1.52;
    createPart('Hook', cylinderGeo(0.009, 0.011, 0.17, 10), wood, { position: [Math.sin(a * Math.PI / 180) * 0.07, y, Math.cos(a * Math.PI / 180) * 0.07], rotation: [Math.cos(a * Math.PI / 180) * 55, 0, -Math.sin(a * Math.PI / 180) * 55], parent: root });
    createPart('HookEnd', sphereGeo(0.016, 10, 8), wood, { position: [Math.sin(a * Math.PI / 180) * 0.14, y + 0.05, Math.cos(a * Math.PI / 180) * 0.14], parent: root });
  }
  createPart('Coat', await roundedBoxGeo(0.4, 0.75, 0.16, 0.06), gameMaterial('#38404a', { roughness: 0.92, flatShading: false, name: 'Wool' }), { position: [0, 1.22, 0.13], parent: root });
  return root;
}
