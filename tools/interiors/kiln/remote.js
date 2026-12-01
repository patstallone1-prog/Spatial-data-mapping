// A television remote: a rounded bar with a grid of buttons.
const meta = { name: 'Remote control' };
async function build() {
  const root = createRoot('Remote');
  const body = gameMaterial('#1e2124', { roughness: 0.5, flatShading: false, name: 'Plastic' });
  const key = gameMaterial('#5b6168', { roughness: 0.6, name: 'Keys' });
  createPart('Body', await roundedBoxGeo(0.05, 0.02, 0.19, 0.008), body, { position: [0, 0.01, 0], parent: root });
  createPart('Power', cylinderGeo(0.006, 0.006, 0.004, 12), gameMaterial('#b3302a', { roughness: 0.5, name: 'Power' }), { position: [0.012, 0.021, -0.07], parent: root });
  for (let r = 0; r < 5; r += 1) for (let c = 0; c < 3; c += 1) createPart('Key', boxGeo(0.009, 0.004, 0.007), key, { position: [-0.013 + c * 0.013, 0.021, -0.04 + r * 0.018], parent: root });
  return root;
}
