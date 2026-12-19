import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

test("historical route keeps disabled run reads while rejecting new work and retry", async () => {
  const source = fileURLToPath(new URL("../app/api/commerce/connections/[connectionId]/historical-import/route.ts", import.meta.url));
  const compiled = await build({
    entryPoints: [source], bundle: true, platform: "node", format: "cjs", write: false,
    plugins: [{ name: "route-fixture", setup(bundler) {
      bundler.onResolve({ filter: /application-session|supabase-control-repository|^next\/server$/ }, ({path}) => ({path, namespace: "fixture"}));
      bundler.onLoad({ filter: /.*/, namespace: "fixture" }, ({path}) => ({
        loader: "js", contents: path === "next/server"
          ? 'export const NextResponse={json:(body,init)=>({body,status:init?.status??200})};'
          : path.endsWith("application-session")
            ? 'export async function resolveApplicationSession(){return fixture.session;}'
            : 'export async function commercePersistenceRequest(path,init){return fixture.persistence(path,init);}',
      }));
    }}],
  });
  for (const [status, retry] of [["disabled",false],["disabled",true],["connected",false],["connected",true]] as const) {
    const calls: string[] = [];
    const fixture = {
      session: {kind:"authenticated", session:{activeOrganization:{id:"org"}, membership:{status:"active"}, user:{id:"operator",status:"active"}, effectivePermissions:["connectors.manage"], permissionOverrides:[]}},
      persistence(path: string, init?: {method:string}) {
        calls.push(init?.method ?? path);
        if (path.startsWith("commerce_provider_connections")) return [{id:"connection",account_id:"account",status}];
        if (path.startsWith("commerce_provider_accounts")) return [{id:"provider"}];
        if (path.includes("status=eq.failed") && retry) return [{id:"retry",records_seen:1,metadata:{next_page:2,from:"2026-11-01 00:00:00",to:"2026-11-02 23:59:59"}}];
        return [];
      },
    };
    const module = {exports:{} as Record<string,(request:Request,context:{params:Promise<{connectionId:string}>})=>Promise<{status:number;body:{code:string}}> >};
    runInNewContext(compiled.outputFiles[0].text,{module,exports:module.exports,fixture,require:createRequire(import.meta.url),URL});
    const context = {params:Promise.resolve({connectionId:"connection"})};
    const get = await module.exports.GET(new Request("https://tracekit.invalid"),context);
    assert.equal(get.status,200);
    calls.length=0;
    const result = await module.exports.POST(new Request("https://tracekit.invalid",{method:"POST",body:JSON.stringify({startDate:"2026-11-01",endDate:"2026-11-02"})}),context);
    assert.equal(result.status,status==="disabled"?409:202,JSON.stringify(result));
    if(status==="disabled") {
      assert.equal(result.body.code,"connection_execution_disabled");
      assert.equal(calls.some(call=>call.startsWith("commerce_sync_runs")||call==="POST"||call==="PATCH"),false);
    } else {
      assert.equal(calls.at(-1),retry?"PATCH":"POST");
    }
  }
});
