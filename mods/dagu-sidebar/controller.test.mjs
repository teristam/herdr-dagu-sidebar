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
    return {code:response.accepted ? 0 : 1, stdout:JSON.stringify(response)};
  };
  const view = new DaguSidebar();
  Object.assign(view, {config:{},snapshot:{server:"http://localhost:8080"},demo:false,
    confirming:workflow,starting:false,unknownNames:new Set(),refreshCount:0});
  view.refresh = () => { view.refreshCount++; };
  const cx = { notify(){}, spawn(fn){tasks.push(Promise.resolve().then(() => fn(cx)));} };
  return {view,cx,calls,workflow,settle:() => Promise.all(tasks)};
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
  assert.ok(f.calls[0][1].includes("--confirm"));
  assert.ok(f.calls[0][1].includes("daily-backup"));
  assert.equal(f.view.action.kind, "success");
  assert.equal(f.view.action.run.workspace, "ops");
  assert.equal(f.view.refreshCount, 1);
});
test("uncertain responses retain the receipt and block duplicate attempts", async () => {
  const f = fixture({error:"Unknown outcome",uncertain:true,run:{name:"daily-backup",dagRunId:"check-me"}});
  f.view.startConfirmed(f.cx);
  await f.settle();
  assert.equal(f.view.action.kind, "unknown");
  assert.equal(f.view.action.run.dagRunId, "check-me");
  f.view.confirming = f.workflow;
  f.view.startConfirmed(f.cx);
  assert.equal(f.calls.length, 1);
});
test("a lost helper response is also uncertain, never automatically retried", async () => {
  const f = fixture(new Error("helper timeout"));
  f.view.startConfirmed(f.cx);
  await f.settle();
  assert.equal(f.view.action.kind, "unknown");
  assert.ok(f.view.unknownNames.has("daily-backup"));
  assert.equal(f.calls.length, 1);
});
test("permission errors stay errors, not success, and mode changes cannot hide an in-flight start", async () => {
  const f = fixture({error:"Dagu denied run control.",uncertain:false});
  f.view.startConfirmed(f.cx);
  f.view.setDemo(true, f.cx);
  assert.equal(f.view.demo, false);
  await f.settle();
  assert.equal(f.view.action.kind, "error");
  assert.equal(f.calls.length, 1);
});
test("workflow trigger is an icon button with an accessible name, not visible Run text", () => {
  const f = fixture();
  const elements = [];
  globalThis.__daguTestHost.element = id => {
    const node = {id, calls:[]};
    let proxy;
    proxy = new Proxy(node, {get(target, key) {
      if (key in target) return target[key];
      if (key === "when") return (condition, apply) => { if (condition) apply(proxy); return proxy; };
      return (...args) => { target.calls.push([key, ...args]); return proxy; };
    }});
    elements.push(node);
    return proxy;
  };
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
