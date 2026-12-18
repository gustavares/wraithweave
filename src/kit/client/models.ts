import { Model, ModelBank } from 'gravemind/client';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import inlined from 'virtual:inline-models';

/**
 * Loads the forge models by name. The normal build fetches `models/<name>.glb`
 * through the engine's ModelBank; the artifact build (`npm run build:artifact`)
 * parses the copies inlined in the bundle, because claude.ai artifacts do not
 * serve .glb files.
 */
export async function loadModels<N extends string>(names: readonly N[]): Promise<Record<N, Model>> {
  let loaded: Model[];
  if (inlined) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loaded = await Promise.all(
      names.map(async (n) => {
        const b64 = inlined![n];
        if (!b64) throw new Error(`model ${n} is not inlined`);
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        return new Model(`models/${n}.glb`, await loader.parseAsync(bytes.buffer, ''));
      })
    );
  } else {
    const bank = new ModelBank();
    loaded = await Promise.all(names.map((n) => bank.load(`models/${n}.glb`)));
  }
  return Object.fromEntries(names.map((n, i) => [n, loaded[i]!])) as Record<N, Model>;
}
