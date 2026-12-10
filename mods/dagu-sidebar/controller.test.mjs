import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";

// Link the actual native View class to inert host imports; never launch Herdr or a server.
globalThis.__daguTestHost = { checking: false, exec: async () => ({}) };
const sources = {
  "gpui-kit": "export class View {}; export const div = () => globalThis.__daguTestHost.element(); export const svg = path => globalThis.__daguTestHost.element('svg:'+path); export const image = () => {};",
  "gpui-base": "export const ScrollHandle = {}; export const Button = {new:id => globalThis.__daguTestHost.element(id)}; export const h_flex = () => globalThis.__daguTestHost.element(); export const v_flex = () => globalThis.__daguTestHost.element();",
  "herdr": `export const checking = () => globalThis.__daguTestHost.checking;
    export const exec = (...args) => globalThis.__daguTestHost.exec(...args);
    export const appHome = () => "/herdr";
    export const theme = () => ({});
    export const run = (...args) => globalThis.__daguTestHost.run?.(...args);
    export const layout = () => globalThis.__daguTestHost.layout;
    export const spaces = () => [];
    export const panes = () => [];
    export const props = () => ({});
    export const openOverlay = () => {};
    export const shared = () => null;
    export const settings = () => ({});
    export const window = () => ({visible:true});
    export const nextCommand = () => new Promise(() => {});`,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    return Object.hasOwn(sources, name) ? {url:"dagu-test:"+name, shortCircuit:true} : next(name, context);
  },
  load(url, context, next) {
    return url.startsWith("dagu-test:") ? {format:"module",source:sources[url.slice(10)],shortCircuit:true} : next(url, context);
  },
});
const { default: DaguSidebar } = await import("./main.js");
const { default: Tabs } = await import("../tabs-graph/main.js");
hooks.deregister();

function fixture(response = {accepted:true,run:{name:"daily-backup",dagRunId:"one-run"}}) {
  const tasks = [], calls = [];
  const workflow = {name:"daily-backup",workspace:"ops"};
  globalThis.__daguTestHost.checking = false;
  globalThis.__daguTestHost.exec = async (...args) => {
    calls.push(args);
    if (response instanceof Error) throw response;
    return {code:response.accepted || response.opened ? 0 : 1, stdout:JSON.stringify(response)};
  };
  const view = new DaguSidebar();
  Object.assign(view, {config:{},snapshot:{server:"http://localhost:8080"},demo:false,
    confirming:workflow,starting:false,actions:new Map(),unknownNames:new Set(),refreshCount:0});
  view.refresh = () => { view.refreshCount++; };
  const cx = { notify(){}, spawn(fn){tasks.push(Promise.resolve().then(() => fn(cx)));} };
  return {view,cx,calls,workflow,settle:() => Promise.all(tasks)};
}
function captureElements() {
  const elements = [];
  globalThis.__daguTestHost.element = id => {
    const node = {id, calls:[]};
    let proxy;
    proxy = new Proxy(node, {get(target, key) {
      if (key === "id") return value => { target.id = value; return proxy; };
      if (key in target) return target[key];
      if (key === "when") return (condition, apply) => { if (condition) apply(proxy); return proxy; };
      return (...args) => { target.calls.push([key, ...args]); return proxy; };
    }});
    elements.push(node);
    return proxy;
  };
  return elements;
}
function descendants(node) {
  return [node,...node.calls.filter(([method]) => method === "child" || method === "children")
    .flatMap(([,value]) => (Array.isArray(value) ? value : [value]).filter(child => child && Array.isArray(child.calls)))
    .flatMap(descendants)];
}
test("no confirmation and demo mode can never send a start", async () => {
  const f = fixture();
  f.view.confirming = null;
  f.view.startConfirmed(f.cx);
  f.view.confirming = f.workflow;
  f.view.demo = true;
  f.view.startConfirmed(f.cx);
  await f.settle();
  assert.equal(f.calls.length, 0);
});
test("double click submits once, with explicit confirmation and no key in argv", async () => {
  const f = fixture();
  f.view.startConfirmed(f.cx);
  f.view.confirming = f.workflow; // even a repeated handler cannot submit twice
  f.view.startConfirmed(f.cx);
  await f.settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][1][0], "-B");
  assert.ok(f.calls[0][1].includes("--confirm"));
  assert.ok(f.calls[0][1].includes("daily-backup"));
  assert.equal(f.view.actions.get(f.workflow.name).kind, "success");
  assert.equal(f.view.actions.get(f.workflow.name).run.workspace, "ops");
  assert.equal(f.view.refreshCount, 1);
});
test("the workflow list stays visible while a start and its background refresh are pending", async () => {
  const f = fixture();
  delete f.view.refresh; // Exercise the real refresh, not the fixture's counter.
  const snapshot = {server:"http://localhost:8080",total:1,workflows:[
    {...f.workflow,schedule:[],latestRun:{statusLabel:"not_started"}},
  ],runs:[],updatedAt:new Date().toISOString()};
  Object.assign(f.view,{snapshot,tab:"workflows",interval:30000,lastAttempt:Date.now(),wasVisible:true,loading:false});
  const replies = [];
  globalThis.__daguTestHost.exec = (...args) => {
    f.calls.push(args);
    return new Promise(resolve => replies.push(resolve));
  };
  const assertVisible = () => {
    const elements = captureElements();
    f.view.render(f.cx);
    const text = elements.flatMap(el => el.calls.filter(([method,value]) => method === "child" && typeof value === "string").map(([,value]) => value));
    assert.ok(text.includes("daily-backup"));
    assert.ok(!text.includes("Reading your workflows…"));
    assert.equal(f.view.tab,"workflows");
  };
  f.view.startConfirmed(f.cx);
  assert.equal(f.view.snapshot,snapshot);
  await Promise.resolve();
  assertVisible();
  replies[0]({code:0,stdout:JSON.stringify({accepted:true,run:{name:f.workflow.name,dagRunId:"background-run"}})});
  for (let i=0;i<10 && f.calls.length<2;i++) await Promise.resolve();
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[1][1][0],"-B");
  assert.ok(f.calls[1][1][1].endsWith("/read_dagu.py"));
  assert.equal(f.view.loading,true);
  assert.equal(f.view.snapshot,snapshot);
  assertVisible();
  replies[1]({code:0,stdout:JSON.stringify(snapshot)});
  await f.settle();
  assertVisible();
  assert.equal(f.view.loading,false);
});
test("folder opening also disables Python bytecode writes", async () => {
  const f = fixture({opened:true});
  f.view.snapshot.dagFolder = {path:"/test/dags",local:true,available:true};
  f.view.openFolder(f.cx);
  await f.settle();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][1][0],"-B");
  assert.ok(f.calls[0][1][1].endsWith("/open_folder.py"));
});
test("uncertain responses retain the receipt and block duplicate attempts", async () => {
  const f = fixture({error:"Unknown outcome",uncertain:true,run:{name:"daily-backup",dagRunId:"check-me"}});
  f.view.startConfirmed(f.cx);
  await f.settle();
  assert.equal(f.view.actions.get(f.workflow.name).kind, "unknown");
  assert.equal(f.view.actions.get(f.workflow.name).run.dagRunId, "check-me");
  f.view.confirming = f.workflow;
  f.view.startConfirmed(f.cx);
  assert.equal(f.calls.length, 1);
});
test("a lost helper response is also uncertain, never automatically retried", async () => {
  const f = fixture(new Error("helper timeout"));
  f.view.startConfirmed(f.cx);
  await f.settle();
  assert.equal(f.view.actions.get(f.workflow.name).kind, "unknown");
  assert.ok(f.view.unknownNames.has("daily-backup"));
  assert.equal(f.calls.length, 1);
});
test("permission errors stay errors, not success, and mode changes cannot hide an in-flight start", async () => {
  const f = fixture({error:"Dagu denied run control.",uncertain:false});
  f.view.startConfirmed(f.cx);
  f.view.setDemo(true, f.cx);
  assert.equal(f.view.demo, false);
  await f.settle();
  assert.equal(f.view.actions.get(f.workflow.name).kind, "error");
  assert.equal(f.calls.length, 1);
});
test("workflow trigger is an icon button with an accessible name, not visible Run text", () => {
  const f = fixture();
  const elements = captureElements();
  f.view.handle = {focus(){}};
  f.view.confirming = null;
  f.view.workflowCard({...f.workflow, latestRun:{statusLabel:"not_started"}, schedule:[]}, 0, {});
  const button = elements.find(el => el.id === "dagu-run-0");
  assert.ok(button);
  assert.ok(button.calls.some(([method,label]) => method === "accessibility_label" && label === "Run daily-backup"));
  assert.ok(elements.some(el => el.id === "svg:mods/dagu-sidebar/play.svg"));
  assert.ok(!button.calls.some(([method,label]) => method === "child" && label === "Run"));
  assert.equal(f.calls.length, 0);
  const click = button.calls.find(([method]) => method === "on_click")[1];
  click({}, f.cx);
  assert.equal(f.view.confirming.name, "daily-backup");
  elements.length = 0;
  f.view.workflowCard({...f.workflow, latestRun:{statusLabel:"not_started"}, schedule:[]}, 0, {});
  f.view.workflowCard({name:"another-workflow",latestRun:{statusLabel:"not_started"},schedule:[]}, 1, {});
  const confirm = elements.find(el => el.id === "dagu-confirm-0");
  const cancel = elements.find(el => el.id === "dagu-cancel-0");
  assert.ok(confirm.calls.some(([method,label]) => method === "child" && label === "Confirm"));
  assert.ok(cancel);
  assert.ok(elements.some(el => el.id === "dagu-run-1")); // the rest of the list remains usable
  assert.ok(!elements.some(el => el.id === "dagu-run-0"));
  cancel.calls.find(([method]) => method === "on_click")[1]({}, f.cx);
  assert.equal(f.view.confirming, null);
  assert.equal(f.calls.length, 0);
});
test("last-run time opens the latest run, with the workflow workspace and no link for never-run/confirm text", () => {
  const f = fixture();
  f.view.confirming = null;
  let elements = captureElements();
  const workflow = {...f.workflow,schedule:[],latestRun:{name:"",dagRunId:"latest/run",statusLabel:"succeeded",startedAt:new Date().toISOString()}};
  f.view.workflowCard(workflow,0,{accent:"#99c2ff",muted:"#667788"});
  const link = elements.find(el => el.id === "dagu-last-run-0");
  assert.ok(link.calls.some(([method,color]) => method === "text_color" && color === "#99c2ff"));
  assert.ok(link.calls.some(([method,size]) => method === "text_size" && size === 12));
  assert.ok(descendants(link).some(node => node.calls.some(([method,width]) => method === "border_b" && width === 1)));
  assert.ok(elements.some(el => el.id === "svg:mods/dagu-sidebar/external.svg"));
  assert.ok(link.calls.some(([method,label]) => method === "accessibility_label" && label === "Open latest run for daily-backup"));
  const urls = [];
  link.calls.find(([method]) => method === "on_click")[1]({}, {open_url:url => urls.push(url)});
  assert.deepEqual(urls,["http://localhost:8080/dag-runs/daily-backup/latest%2Frun?workspace=ops"]);
  f.view.confirming = workflow;
  elements = captureElements();
  f.view.workflowCard(workflow,0,{});
  assert.ok(!elements.some(el => el.id === "dagu-last-run-0"));
  f.view.confirming = null;
  elements = captureElements();
  f.view.workflowCard({...workflow,latestRun:{statusLabel:"not_started"}},0,{});
  assert.ok(!elements.some(el => el.id === "dagu-last-run-0"));
});
test("run feedback is inside its own workflow row, not a top banner or another workflow", async () => {
  const f = fixture();
  f.view.startConfirmed(f.cx);
  await f.settle();
  const snapshot = {server:"http://localhost:8080",total:2,workflows:[
    {...f.workflow,schedule:[],latestRun:{statusLabel:"not_started"}},
    {name:"other-workflow",schedule:[],latestRun:{statusLabel:"not_started"}},
  ],runs:[],updatedAt:new Date().toISOString()};
  Object.assign(f.view,{snapshot,tab:"workflows",interval:30000,lastAttempt:Date.now(),wasVisible:true,loading:false});
  f.view.actions.set("other-workflow",{kind:"error",message:"Other workflow denied."});
  const elements = captureElements();
  const root = f.view.render(f.cx);
  const scroll = elements.find(el => el.id === "dagu-scroll-workflows");
  const rows = scroll.calls.find(([method]) => method === "children")[1];
  const requested = elements.find(el => el.id === "dagu-feedback-daily-backup");
  const denied = elements.find(el => el.id === "dagu-feedback-other-workflow");
  assert.ok(descendants(rows[0]).some(node => node.calls === requested.calls));
  assert.ok(!descendants(rows[1]).some(node => node.calls === requested.calls));
  assert.ok(descendants(rows[1]).some(node => node.calls === denied.calls));
  assert.ok(!root.calls.some(([method,node]) => method === "child" && node?.calls === requested.calls));
  assert.ok(!elements.some(el => el.id === "dagu-inspect-run"));
  const link = elements.find(el => el.id === "dagu-receipt-daily-backup");
  assert.ok(descendants(link).some(node => node.calls.some(([method,label]) => method === "child" && label === "Run requested")));
  const urls = [];
  link.calls.find(([method]) => method === "on_click")[1]({}, {open_url:url => urls.push(url)});
  assert.deepEqual(urls,["http://localhost:8080/dag-runs/daily-backup/one-run?workspace=ops"]);
});
test("neutral, pending, requested, failed and unknown states share the same fixed footer geometry", () => {
  const f = fixture();
  f.view.confirming = null;
  const workflow = {...f.workflow,schedule:[],latestRun:{name:"daily-backup",dagRunId:"prior",statusLabel:"succeeded",startedAt:new Date().toISOString()}};
  const detail = "A long run-control explanation that must stay in the tooltip. ".repeat(8);
  for (const kind of [null,"pending","success","error","unknown"]) {
    f.view.actions.clear();
    if (kind) f.view.actions.set(workflow.name,{kind,message:detail,run:kind === "success" || kind === "unknown" ? {name:workflow.name,dagRunId:"new-run"} : null});
    const elements = captureElements();
    const row = f.view.workflowCard(workflow,0,{});
    assert.equal(row.calls.filter(([method]) => method === "child").length,2,kind); // no extra feedback line
    const footer = elements.find(el => el.id === "dagu-footer-0");
    const slot = elements.find(el => el.id === "dagu-status-slot-0");
    assert.ok(footer.calls.some(([method,height]) => method === "h" && height === 27),kind);
    assert.ok(slot.calls.some(([method,width]) => method === "w" && width === 112),kind);
    assert.ok(slot.calls.some(([method,height]) => method === "h" && height === 23),kind);
    if (kind) {
      const feedback = elements.find(el => el.id === "dagu-feedback-daily-backup");
      assert.ok(descendants(footer).some(node => node.calls === feedback.calls),kind);
      assert.ok(feedback.calls.some(([method,hint]) => method === "tooltip" && hint.includes(detail)),kind);
      assert.ok(!descendants(feedback).some(node => node.calls.some(([method,value]) => method === "child" && value === detail)),kind);
    }
  }
  f.view.confirming = workflow;
  const elements = captureElements();
  const row = f.view.workflowCard(workflow,0,{});
  assert.equal(row.calls.filter(([method]) => method === "child").length,2);
  assert.ok(elements.find(el => el.id === "dagu-footer-0").calls.some(([method,height]) => method === "h" && height === 27));
});
test("Dagu is hidden in the same panel stack as Files and Git, never a permanent block", () => {
  const layout = JSON.parse(readFileSync(new URL("../../layouts/dagu-sidebar.json", import.meta.url)));
  const find = (node,id) => node.id === id ? node : (node.children ?? []).map(child => find(child,id)).find(Boolean);
  const panel = find(layout,"panel"), stack = find(layout,"panel-body");
  assert.equal(panel.hidden, true);
  assert.ok(stack.children.some(child => child.id === "dagu" && child.content.mod === "dagu-sidebar"));
  assert.equal(find(layout,"right-sidebar-upper").children.length, 1);
  assert.equal(find(layout,"dagu").content.props.panelId, "panel");
  const calls = [];
  globalThis.__daguTestHost.layout = layout;
  globalThis.__daguTestHost.run = (...args) => calls.push(args);
  const tabs = new Tabs();
  tabs.togglePanel("dagu");
  assert.deepEqual(calls, [["layout.select",{stack:"panel-body",child:"dagu"}],["layout.show",{id:"panel"}]]);
  calls.length = 0;
  panel.hidden = false;
  stack.active = "dagu";
  tabs.togglePanel("dagu");
  assert.deepEqual(calls, [["layout.hide",{id:"panel"}]]);
});
test("herdr-app check never starts helpers or polling", () => {
  globalThis.__daguTestHost.checking = true;
  const view = new DaguSidebar();
  let backgroundCalls = 0;
  view.init({}, {focus_handle:() => ({}),spawn(){backgroundCalls++;},timer:{every(){backgroundCalls++;}}});
  assert.equal(backgroundCalls, 0);
  globalThis.__daguTestHost.checking = false;
});
