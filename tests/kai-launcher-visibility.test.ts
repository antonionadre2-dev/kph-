import test from 'node:test';
import assert from 'node:assert/strict';
import {launcherIntersectsControls,type Rectangle} from '../src/kai/launcher-visibility';
const rect=(left:number,top:number,width:number,height:number):Rectangle=>({left,top,width,height,right:left+width,bottom:top+height});
test('Kai yields its floating corner to visible controls before the visitor first taps a field',()=>{
  const launcher=rect(320,750,56,56);
  assert.equal(launcherIntersectsControls(launcher,[rect(20,740,350,48)]),true);
  assert.equal(launcherIntersectsControls(launcher,[rect(20,660,350,48)]),false);
  assert.equal(launcherIntersectsControls(launcher,[rect(320,806,56,48)]),false,'adjacent controls are not occluded');
  assert.equal(launcherIntersectsControls(launcher,[rect(330,760,0,48)]),false,'hidden controls do not hide the helper');
  assert.equal(launcherIntersectsControls(launcher,[]),false);
});
