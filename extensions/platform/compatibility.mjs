function compare(a='0.0.0',b='0.0.0'){const left=String(a).split('.').map(Number),right=String(b).split('.').map(Number);for(let i=0;i<3;i++){if((left[i]||0)!==(right[i]||0))return (left[i]||0)>(right[i]||0)?1:-1}return 0;}
/** Stable API major check and minimum Atlas host version validation. */
export class ExtensionCompatibilityManager {
  constructor({ atlasVersion, apiVersion }) { this.atlasVersion=atlasVersion;this.apiVersion=apiVersion; }
  inspect(manifest) {
    const compatible = Number(manifest.apiVersion.split('.')[0]) === Number(this.apiVersion.split('.')[0]) && compare(manifest.minimumAtlasVersion,this.atlasVersion) <= 0;
    return { compatible, apiVersion: manifest.apiVersion, minimumAtlasVersion: manifest.minimumAtlasVersion, atlasVersion: this.atlasVersion, reason: compatible ? null : Number(manifest.apiVersion.split('.')[0]) !== Number(this.apiVersion.split('.')[0]) ? `Requires API ${manifest.apiVersion}` : `Requires Atlas IDE ${manifest.minimumAtlasVersion}` };
  }
  assert(manifest) { const result=this.inspect(manifest);if(!result.compatible)throw new Error(result.reason);return result; }
}
