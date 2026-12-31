import { afterEach, expect } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export function planted(path: string) {
  return {
    findings: [
      {
        title: "Planted defect",
        body: "Body",
        priority: "P1",
        confidence: 0.9,
        category: "bug",
        code_location: { file_path: path, line: 1 },
      },
    ],
    overall_correctness: "patch is incorrect",
    overall_explanation: "Planted.",
    overall_confidence: 0.9,
  };
}
export const clean = {
  findings: [],
  overall_correctness: "patch is correct",
  overall_explanation: "OK",
  overall_confidence: 0.9,
};

const stub = String.raw`#!/usr/bin/env bun
import {basename} from "node:path"
import {existsSync,writeFileSync,readFileSync} from "node:fs"
const env=process.env,engine=basename(process.argv[1]),args=process.argv.slice(2)
const arg=key=>args[args.indexOf(key)+1]
const prompt=engine==="droid"?readFileSync(arg("-f"),"utf8"):engine==="copilot"?readFileSync("prompt.txt","utf8"):await Bun.stdin.text()
const prefix=env.TRACE+"/"+engine
writeFileSync(prefix+".prompt",prompt)
if(env.REVIEW_TEST_PROBE)writeFileSync(prefix+".probe",readFileSync(env.REVIEW_TEST_PROBE))
writeFileSync(prefix+".args",JSON.stringify(args))
if(env.BARRIER){
 writeFileSync(prefix+".ready","")
 for(let i=0;i<200&&!env.BARRIER.split(",").every(n=>existsSync(env.TRACE+"/"+n+".ready"));i++)await Bun.sleep(10)
 if(!env.BARRIER.split(",").every(n=>existsSync(env.TRACE+"/"+n+".ready")))process.exit(8)
}
if(env.FAIL?.split(",").includes(engine)){console.error("stub failed");process.exit(9)}
let report=env.REPORT??env.CLEAN
if(env.HARNESS&&prompt.includes("+  return execSync"))report=env.UNSAFE
if(env.RAW!==undefined){process.stdout.write(env.RAW);process.exit(0)}
if(engine==="codex"){
 writeFileSync(arg("--output-last-message"),report)
 if(args.includes("--json")){
 console.log(JSON.stringify({type:"item.started",item:{text:"hidden chatter"}}))
 console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:17}}))
 }
}else if(engine==="claude"){
 if(args.includes("--verbose"))console.log(JSON.stringify({type:"system"}))
 console.log(JSON.stringify({type:"result",structured_output:JSON.parse(report),total_cost_usd:0.02}))
}else if(engine==="droid")console.log(JSON.stringify({part:{text:report}}))
else console.log(JSON.stringify({data:{content:report}}))
`;

export function setup() {
  const root = mkdtempSync(join(tmpdir(), "autoreview-test."));
  dirs.push(root);
  const repo = join(root, "repo");
  mkdirSync(repo);
  const env: Record<string, string> = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    TRACE: root,
    CLEAN: JSON.stringify(clean),
    UNSAFE: JSON.stringify(planted("app.js")).replace("Body", "command"),
  };
  for (const [key, value] of Object.entries(process.env))
    if (
      value !== undefined &&
      !/^(GIT_|AUTOREVIEW_|CODEX_BIN|CLAUDE_BIN|DROID_BIN|COPILOT_BIN)/.test(key)
    )
      env[key] = value;
  for (const name of ["codex", "claude", "droid", "copilot"]) {
    const file = join(root, name);
    writeFileSync(file, stub, { mode: 0o755 });
    env[name.toUpperCase() + "_BIN"] = file;
  }
  function command(cmd: string[], stdin?: Buffer) {
    const p = Bun.spawnSync(cmd, { cwd: repo, env, stdin: stdin ?? "ignore", timeout: 60000 });
    return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
  }
  function git(...args: string[]) {
    const r = command(["git", ...args]);
    expect(r.code, r.err).toBe(0);
    return r.out.trim();
  }
  function write(name: string, text = "new\n") {
    writeFileSync(join(repo, name), text);
  }
  function commit() {
    git("add", "-A");
    git("commit", "-q", "-m", "change");
  }
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  write("base.js", "base\n");
  commit();
  const cli = (...args: string[]) => command([join(import.meta.dir, "autoreview"), ...args]);
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  return { root, repo, env, git, write, commit, cli, read, command };
}
