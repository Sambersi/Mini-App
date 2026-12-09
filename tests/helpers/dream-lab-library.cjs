'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createDreamLabLibraryRouter}=require('../../src/http/dreamLabLibrary');
function mountLibrary(app){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mybot-lab-library-'));
 app.use('/dream-lab-api',createDreamLabLibraryRouter({directory:root}));
 const cleanup=()=>{if(!path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep))throw Error('UNSAFE_TEST_PATH');fs.rmSync(root,{recursive:true,force:true});};cleanup.directory=root;return cleanup;
}
module.exports={mountLibrary};
