// Run from the repository root: node --test tests/corners.test.cjs
// Test the production functions directly from index.html, without browser/CDN dependencies.
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const html = readFileSync(path.join(__dirname, "..", "index.html"), "utf8").replace(/\r\n/g, "\n");
const main = html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
new vm.Script(main); // Syntax-check the complete application script.
function line(name) {
  const match = main.match(new RegExp("^const " + name + "=.*$", "m"));
  assert.ok(match, "Missing " + name);
  return match[0];
}
function fn(name) {
  const start = main.indexOf("\nfunction " + name + "(");
  assert.notEqual(start, -1, "Missing " + name);
  const end = main.indexOf("\n}", start);
  assert.notEqual(end, -1);
  return main.slice(start, end + 2);
}
function section(start, end) {
  const a = main.indexOf(start), b = main.indexOf(end, a);
  assert.ok(a >= 0 && b > a, "Missing source section: " + start);
  return main.slice(a, b);
}
const code = [
  section('const EST=', 'const BASE_GROUPS='),
  line("num"), line("r2"), line("fmt"), line("shortName"),
  fn("segAdd"), fn("roomsTotal"), fn("opsCalc"), fn("recalcRoom"),
  section("const TECH_CORNER_STEPS=", "function techChanged("),
  fn("roomShares"), fn("renderTechSum"), fn("calc"),
  'const CAT=BASE_CAT, PAINT_SPLIT=new Set(), reserve=0, prices={};',
  'let S; const uid=()=>String(Math.random()); const summary={}; const $=()=>summary;',
  'globalThis.api={',
  '  set(rooms,height){ S={rooms,height,docMats:[],works:[],tech:{...TECH_DEF}}; },',
  '  recalc(){ S.rooms.forEach(r=>recalcRoom(r,"seg")); },',
  '  volumes:techVolumes, cornerWorks(scheme){ return buildTechWorks({...TECH_DEF,scheme}).filter(w=>w.type==="fb_corner"); },',
  '  applyTech, getWorks:()=>S.works, manual(w){S.works.push(w);},',
  '  shares(w){return roomShares(w,CAT[w.type]);},',
  '  summary(){renderTechSum();return summary.innerHTML;}, materials:calc',
  '};'
].join("\n");
const context = vm.createContext({});
vm.runInContext(code, context);
const api = context.api;
const local = x => JSON.parse(JSON.stringify(x));
const room = (segs = [], height = 3) => ({len:5,wid:4,height,segs});
const segment = (t="add", l=2, d=1, n=1) => ({t,l,d,n});
function check(rooms, expected, height) {
  api.set(rooms,height);
  api.recalc();
  assert.deepEqual(local(api.volumes()), expected);
}
test("rectangle: 12 m internal + 18 m ceiling", () => {
  check([room()], {W:54,F:20,CI:12,CO:0,CP:18,C:30,P:18});
  assert.deepEqual(local(api.cornerWorks("k3")).map(w=>[w.cornerKind,w.qty]), [["CI",12],["CP",18]]);
});
test("control niche 2 x 1: 44 m, not 32 m; area and perimeter retained", () => {
  const r=room([segment()]);
  check([r], {W:60,F:22,CI:18,CO:6,CP:20,C:44,P:20});
  assert.equal(4*r.height+r.perimeter,32);
});
test("projection 2 x 1: same corner lengths, opposite floor adjustment", () => {
  check([room([segment("sub")])], {W:60,F:18,CI:18,CO:6,CP:20,C:44,P:20});
});
test("two niches: each adds four vertical edges; quantity respected", () => {
  check([room([segment("add",2,1,2)])], {W:66,F:24,CI:24,CO:12,CP:22,C:58,P:22});
});
test("mixed niche and projection; unequal depths", () => {
  check([room([segment(),segment("sub",1.5,0.5)])], {W:63,F:21.25,CI:24,CO:12,CP:21,C:57,P:21});
});
test("incomplete and zero-depth segments are ignored; blank quantity defaults to one", () => {
  check([room([segment("add","",1),segment("sub",2,0),segment("sub",-1,3),segment("add","2","0,5","")])],
    {W:57,F:21,CI:18,CO:6,CP:19,C:43,P:19});
});
test("multiple rooms and project-height fallback", () => {
  check([room([segment()]),room([],"")], {W:105,F:42,CI:28,CO:6,CP:38,C:72,P:38},2.5);
  assert.deepEqual(local(api.shares({type:"fb_corner",cornerKind:"CI"})),[18/28,10/28]);
  assert.deepEqual(local(api.shares({type:"fb_corner",cornerKind:"CO"})),[1,0]);
  assert.deepEqual(local(api.shares({type:"fb_corner",cornerKind:"CP"})),[20/38,18/38]);
});
test("openings do not subtract the corner lengths", () => {
  const r=room([segment()]); r.open=5;
  check([r], {W:55,F:22,CI:18,CO:6,CP:20,C:44,P:20});
});
test("manual perimeter used as entered; no depth added a second time", () => {
  const r={...room([segment()]), walls:63, floor:22, perimeter:21};
  api.set([r]);
  assert.deepEqual(local(api.volumes()),{W:63,F:22,CI:18,CO:6,CP:21,C:45,P:21});
});
test("manual rooms without dimensions retain the rectangular estimate", () => {
  api.set([{height:3,walls:54,floor:20,perimeter:18,segs:[segment()]}]);
  assert.deepEqual(local(api.volumes()),{W:54,F:20,CI:12,CO:0,CP:18,C:30,P:18});
});
test("missing heights and empty projects do not generate corner work", () => {
  api.set([{len:5,wid:4,perimeter:18,floor:20}]);
  assert.equal(api.volumes().C,0);
  assert.equal(api.cornerWorks("k3").length,0);
  check([], {W:0,F:0,CI:0,CO:0,CP:0,C:0,P:0});
});
test("every technology generates three separate positive rows summing to 44", () => {
  api.set([room([segment()])]);api.recalc();
  for(const scheme of ["k3","glue","plain","finish"]){
    const rows=local(api.cornerWorks(scheme));
    assert.deepEqual(rows.map(w=>[w.cornerKind,w.qty]),[["CI",18],["CO",6],["CP",20]]);
    assert.equal(rows.reduce((sum,w)=>sum+w.qty,0),44);
    const tape=api.materials(rows).find(m=>m.key==="tufftape");
    assert.ok(Math.abs(tape.base-44*1.05)<1e-9);
    assert.equal(tape.parts.length,3);
  }
  assert.match(api.summary(),/углы и примыкания <b>44 м.п.<\/b>/);
});
test("automatic regeneration replaces old automatic work, keeps manual work", () => {
  api.set([room([segment()])]);api.recalc();
  api.manual({type:"fb_corner",qty:32,auto:true});
  api.manual({type:"other",qty:7});
  api.applyTech();
  const works=local(api.getWorks());
  assert.equal(works.filter(w=>w.type==="fb_corner").reduce((n,w)=>n+w.qty,0),44);
  assert.ok(works.some(w=>w.type==="other"&&w.qty===7));
});
