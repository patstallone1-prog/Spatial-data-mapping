// A shop mannequin torso on a stand, dressed in a shirt. Front +z.
const meta = { name: 'Display mannequin' };
async function build() {
  const root = createRoot('Mannequin');
  const form = gameMaterial('#ece6dc', { roughness: 0.5, flatShading: false, name: 'Form' });
  const stand = gameMaterial('#2a2a2a', { metalness: 0.6, roughness: 0.35, name: 'Stand' });
  createPart('Base', cylinderGeo(0.2, 0.22, 0.03, 32), stand, { position: [0, 0.015, 0], parent: root });
  createPart('Pole', cylinderGeo(0.015, 0.015, 0.9, 16), stand, { position: [0, 0.48, 0], parent: root });
  createPart('Hips', capsuleXGeo(0.13, 0.12, 8, 16), form, { position: [0, 0.98, 0], parent: root });
  createPart('Torso', await roundedBoxGeo(0.36, 0.5, 0.22, 0.09), gameMaterial('#3d5a80', { roughness: 0.9, flatShading: false, name: 'Shirt' }), { position: [0, 1.26, 0], parent: root });
  createPart('Neck', cylinderGeo(0.05, 0.06, 0.12, 16), form, { position: [0, 1.56, 0], parent: root });
  createPart('Head', sphereGeo(0.1, 24, 16), form, { position: [0, 1.7, 0], scale: [0.85, 1.1, 0.95], parent: root });
  return root;
}
