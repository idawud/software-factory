import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/isexe/windows.js
var require_windows = __commonJS({
  "node_modules/isexe/windows.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function checkPathExt(path, options) {
      var pathext = options.pathExt !== void 0 ? options.pathExt : process.env.PATHEXT;
      if (!pathext) {
        return true;
      }
      pathext = pathext.split(";");
      if (pathext.indexOf("") !== -1) {
        return true;
      }
      for (var i = 0; i < pathext.length; i++) {
        var p = pathext[i].toLowerCase();
        if (p && path.substr(-p.length).toLowerCase() === p) {
          return true;
        }
      }
      return false;
    }
    function checkStat(stat, path, options) {
      if (!stat.isSymbolicLink() && !stat.isFile()) {
        return false;
      }
      return checkPathExt(path, options);
    }
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, path, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), path, options);
    }
  }
});

// node_modules/isexe/mode.js
var require_mode = __commonJS({
  "node_modules/isexe/mode.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), options);
    }
    function checkStat(stat, options) {
      return stat.isFile() && checkMode(stat, options);
    }
    function checkMode(stat, options) {
      var mod = stat.mode;
      var uid = stat.uid;
      var gid = stat.gid;
      var myUid = options.uid !== void 0 ? options.uid : process.getuid && process.getuid();
      var myGid = options.gid !== void 0 ? options.gid : process.getgid && process.getgid();
      var u = parseInt("100", 8);
      var g = parseInt("010", 8);
      var o = parseInt("001", 8);
      var ug = u | g;
      var ret = mod & o || mod & g && gid === myGid || mod & u && uid === myUid || mod & ug && myUid === 0;
      return ret;
    }
  }
});

// node_modules/isexe/index.js
var require_isexe = __commonJS({
  "node_modules/isexe/index.js"(exports, module) {
    var fs = __require("fs");
    var core;
    if (process.platform === "win32" || global.TESTING_WINDOWS) {
      core = require_windows();
    } else {
      core = require_mode();
    }
    module.exports = isexe;
    isexe.sync = sync;
    function isexe(path, options, cb) {
      if (typeof options === "function") {
        cb = options;
        options = {};
      }
      if (!cb) {
        if (typeof Promise !== "function") {
          throw new TypeError("callback not provided");
        }
        return new Promise(function(resolve, reject) {
          isexe(path, options || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve(is);
            }
          });
        });
      }
      core(path, options || {}, function(er, is) {
        if (er) {
          if (er.code === "EACCES" || options && options.ignoreErrors) {
            er = null;
            is = false;
          }
        }
        cb(er, is);
      });
    }
    function sync(path, options) {
      try {
        return core.sync(path, options || {});
      } catch (er) {
        if (options && options.ignoreErrors || er.code === "EACCES") {
          return false;
        } else {
          throw er;
        }
      }
    }
  }
});

// node_modules/which/which.js
var require_which = __commonJS({
  "node_modules/which/which.js"(exports, module) {
    var isWindows = process.platform === "win32" || process.env.OSTYPE === "cygwin" || process.env.OSTYPE === "msys";
    var path = __require("path");
    var COLON = isWindows ? ";" : ":";
    var isexe = require_isexe();
    var getNotFoundError = (cmd) => Object.assign(new Error(`not found: ${cmd}`), { code: "ENOENT" });
    var getPathInfo = (cmd, opt) => {
      const colon = opt.colon || COLON;
      const pathEnv = cmd.match(/\//) || isWindows && cmd.match(/\\/) ? [""] : [
        // windows always checks the cwd first
        ...isWindows ? [process.cwd()] : [],
        ...(opt.path || process.env.PATH || /* istanbul ignore next: very unusual */
        "").split(colon)
      ];
      const pathExtExe = isWindows ? opt.pathExt || process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM" : "";
      const pathExt = isWindows ? pathExtExe.split(colon) : [""];
      if (isWindows) {
        if (cmd.indexOf(".") !== -1 && pathExt[0] !== "")
          pathExt.unshift("");
      }
      return {
        pathEnv,
        pathExt,
        pathExtExe
      };
    };
    var which = (cmd, opt, cb) => {
      if (typeof opt === "function") {
        cb = opt;
        opt = {};
      }
      if (!opt)
        opt = {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      const step = (i) => new Promise((resolve, reject) => {
        if (i === pathEnv.length)
          return opt.all && found.length ? resolve(found) : reject(getNotFoundError(cmd));
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        resolve(subStep(p, i, 0));
      });
      const subStep = (p, i, ii) => new Promise((resolve, reject) => {
        if (ii === pathExt.length)
          return resolve(step(i + 1));
        const ext = pathExt[ii];
        isexe(p + ext, { pathExt: pathExtExe }, (er, is) => {
          if (!er && is) {
            if (opt.all)
              found.push(p + ext);
            else
              return resolve(p + ext);
          }
          return resolve(subStep(p, i, ii + 1));
        });
      });
      return cb ? step(0).then((res) => cb(null, res), cb) : step(0);
    };
    var whichSync = (cmd, opt) => {
      opt = opt || {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      for (let i = 0; i < pathEnv.length; i++) {
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        for (let j2 = 0; j2 < pathExt.length; j2++) {
          const cur = p + pathExt[j2];
          try {
            const is = isexe.sync(cur, { pathExt: pathExtExe });
            if (is) {
              if (opt.all)
                found.push(cur);
              else
                return cur;
            }
          } catch (ex) {
          }
        }
      }
      if (opt.all && found.length)
        return found;
      if (opt.nothrow)
        return null;
      throw getNotFoundError(cmd);
    };
    module.exports = which;
    which.sync = whichSync;
  }
});

// node_modules/path-key/index.js
var require_path_key = __commonJS({
  "node_modules/path-key/index.js"(exports, module) {
    "use strict";
    var pathKey = (options = {}) => {
      const environment = options.env || process.env;
      const platform = options.platform || process.platform;
      if (platform !== "win32") {
        return "PATH";
      }
      return Object.keys(environment).reverse().find((key) => key.toUpperCase() === "PATH") || "Path";
    };
    module.exports = pathKey;
    module.exports.default = pathKey;
  }
});

// node_modules/cross-spawn/lib/util/resolveCommand.js
var require_resolveCommand = __commonJS({
  "node_modules/cross-spawn/lib/util/resolveCommand.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var which = require_which();
    var getPathKey = require_path_key();
    function getPathExt(env) {
      const key = Object.keys(env).find((name) => name.toUpperCase() === "PATHEXT");
      return key ? env[key] : void 0;
    }
    function resolveCommandAttempt(parsed, withoutPathExt) {
      const env = parsed.options.env || process.env;
      const cwd = process.cwd();
      const hasCustomCwd = parsed.options.cwd != null;
      const shouldSwitchCwd = hasCustomCwd && process.chdir !== void 0 && !process.chdir.disabled;
      if (shouldSwitchCwd) {
        try {
          process.chdir(parsed.options.cwd);
        } catch (err) {
        }
      }
      let resolved;
      try {
        resolved = which.sync(parsed.command, {
          path: env[getPathKey({ env })],
          pathExt: withoutPathExt ? path.delimiter : getPathExt(env)
        });
      } catch (e) {
      } finally {
        if (shouldSwitchCwd) {
          process.chdir(cwd);
        }
      }
      if (resolved) {
        resolved = path.resolve(hasCustomCwd ? parsed.options.cwd : "", resolved);
      }
      return resolved;
    }
    function resolveCommand(parsed) {
      return resolveCommandAttempt(parsed) || resolveCommandAttempt(parsed, true);
    }
    module.exports = resolveCommand;
  }
});

// node_modules/cross-spawn/lib/util/escape.js
var require_escape = __commonJS({
  "node_modules/cross-spawn/lib/util/escape.js"(exports, module) {
    "use strict";
    var metaCharsRegExp = /([()\][!^"`<>&|;, *?])/g;
    var lineBreakRegExp = /[\r\n]/;
    function assertNoLineBreaks(arg) {
      if (lineBreakRegExp.test(arg)) {
        throw new TypeError("The command and its arguments cannot contain line breaks when executed through cmd.exe");
      }
    }
    function escapePercent(arg) {
      return arg.replace(/%/g, "%%cd:~,%");
    }
    function quoteArgument(arg, escapedQuote) {
      let quoted = '"';
      let backslashes = 0;
      for (const char of arg) {
        if (char === "\\") {
          backslashes += 1;
          continue;
        }
        if (char === '"') {
          quoted += "\\".repeat(backslashes * 2) + escapedQuote;
        } else {
          quoted += "\\".repeat(backslashes) + char;
        }
        backslashes = 0;
      }
      return `${quoted}${"\\".repeat(backslashes * 2)}"`;
    }
    function escapeCommand(arg) {
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      arg = quoteArgument(arg, '\\"');
      arg = escapePercent(arg.replace(metaCharsRegExp, "^$1"));
      return arg;
    }
    function escapeBatchCommand(arg) {
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeBatchArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      return escapePercent(quoteArgument(arg, '""'));
    }
    module.exports.command = escapeCommand;
    module.exports.argument = escapeArgument;
    module.exports.batchCommand = escapeBatchCommand;
    module.exports.batchArgument = escapeBatchArgument;
  }
});

// node_modules/shebang-regex/index.js
var require_shebang_regex = __commonJS({
  "node_modules/shebang-regex/index.js"(exports, module) {
    "use strict";
    module.exports = /^#!(.*)/;
  }
});

// node_modules/shebang-command/index.js
var require_shebang_command = __commonJS({
  "node_modules/shebang-command/index.js"(exports, module) {
    "use strict";
    var shebangRegex = require_shebang_regex();
    module.exports = (string = "") => {
      const match = string.match(shebangRegex);
      if (!match) {
        return null;
      }
      const [path, argument] = match[0].replace(/#! ?/, "").split(" ");
      const binary = path.split("/").pop();
      if (binary === "env") {
        return argument;
      }
      return argument ? `${binary} ${argument}` : binary;
    };
  }
});

// node_modules/cross-spawn/lib/util/readShebang.js
var require_readShebang = __commonJS({
  "node_modules/cross-spawn/lib/util/readShebang.js"(exports, module) {
    "use strict";
    var fs = __require("fs");
    var shebangCommand = require_shebang_command();
    function readShebang(command) {
      const size = 150;
      const buffer = Buffer.alloc(size);
      let fd;
      try {
        fd = fs.openSync(command, "r");
        fs.readSync(fd, buffer, 0, size, 0);
      } catch (e) {
      } finally {
        if (fd !== void 0) {
          try {
            fs.closeSync(fd);
          } catch (e) {
          }
        }
      }
      return shebangCommand(buffer.toString());
    }
    module.exports = readShebang;
  }
});

// node_modules/cross-spawn/lib/parse.js
var require_parse = __commonJS({
  "node_modules/cross-spawn/lib/parse.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var resolveCommand = require_resolveCommand();
    var escape = require_escape();
    var readShebang = require_readShebang();
    var isWin = process.platform === "win32";
    var isExecutableRegExp = /\.(?:com|exe)$/i;
    var isBatchFileRegExp = /\.(?:bat|cmd)$/i;
    var trailingDotsAndSpacesRegExp = /[.\s]+$/;
    function detectShebang(parsed) {
      parsed.file = resolveCommand(parsed);
      const shebang = parsed.file && readShebang(parsed.file);
      if (shebang) {
        parsed.args.unshift(parsed.file);
        parsed.command = shebang;
        return resolveCommand(parsed);
      }
      return parsed.file;
    }
    function isBatchFile(parsed, commandFile) {
      if (commandFile) {
        return isBatchFileRegExp.test(commandFile.replace(trailingDotsAndSpacesRegExp, ""));
      }
      const command = parsed.command.replace(trailingDotsAndSpacesRegExp, "");
      const file = command !== parsed.command ? resolveCommand(Object.assign({}, parsed, { command })) : null;
      return isBatchFileRegExp.test(file || command);
    }
    function parseNonShell(parsed) {
      if (!isWin) {
        return parsed;
      }
      parsed.command = parsed.command.replace(/"/g, "");
      const commandFile = detectShebang(parsed);
      const needsShell = !isExecutableRegExp.test(commandFile);
      if (parsed.options.forceShell || needsShell) {
        parsed.command = path.normalize(parsed.command);
        if (isBatchFile(parsed, commandFile)) {
          parsed.command = escape.batchCommand(commandFile ? path.normalize(commandFile) : parsed.command);
          parsed.args = parsed.args.map((arg) => escape.batchArgument(arg));
        } else {
          parsed.command = escape.command(parsed.command);
          parsed.args = parsed.args.map((arg) => escape.argument(arg));
        }
        const shellCommand = [parsed.command].concat(parsed.args).join(" ");
        parsed.args = ["/d", "/e:on", "/v:off", "/s", "/c", `"${shellCommand}"`];
        parsed.command = process.env.comspec || "cmd.exe";
        parsed.options.windowsVerbatimArguments = true;
      }
      return parsed;
    }
    function parse(command, args, options) {
      if (args && !Array.isArray(args)) {
        options = args;
        args = null;
      }
      args = args ? args.slice(0) : [];
      options = Object.assign({}, options);
      const parsed = {
        command,
        args,
        options,
        file: void 0,
        original: {
          command,
          args
        }
      };
      return options.shell ? parsed : parseNonShell(parsed);
    }
    module.exports = parse;
  }
});

// node_modules/cross-spawn/lib/enoent.js
var require_enoent = __commonJS({
  "node_modules/cross-spawn/lib/enoent.js"(exports, module) {
    "use strict";
    var isWin = process.platform === "win32";
    function notFoundError(original, syscall) {
      return Object.assign(new Error(`${syscall} ${original.command} ENOENT`), {
        code: "ENOENT",
        errno: "ENOENT",
        syscall: `${syscall} ${original.command}`,
        path: original.command,
        spawnargs: original.args
      });
    }
    function hookChildProcess(cp, parsed) {
      if (!isWin) {
        return;
      }
      const originalEmit = cp.emit;
      cp.emit = function(name, arg1) {
        if (name === "exit") {
          const err = verifyENOENT(arg1, parsed);
          if (err) {
            return originalEmit.call(cp, "error", err);
          }
        }
        return originalEmit.apply(cp, arguments);
      };
    }
    function verifyENOENT(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawn");
      }
      return null;
    }
    function verifyENOENTSync(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawnSync");
      }
      return null;
    }
    module.exports = {
      hookChildProcess,
      verifyENOENT,
      verifyENOENTSync,
      notFoundError
    };
  }
});

// node_modules/cross-spawn/index.js
var require_cross_spawn = __commonJS({
  "node_modules/cross-spawn/index.js"(exports, module) {
    "use strict";
    var cp = __require("child_process");
    var parse = require_parse();
    var enoent = require_enoent();
    function spawn2(command, args, options) {
      const parsed = parse(command, args, options);
      const spawned = cp.spawn(parsed.command, parsed.args, parsed.options);
      enoent.hookChildProcess(spawned, parsed);
      return spawned;
    }
    function spawnSync(command, args, options) {
      const parsed = parse(command, args, options);
      const result = cp.spawnSync(parsed.command, parsed.args, parsed.options);
      result.error = result.error || enoent.verifyENOENTSync(result.status, parsed);
      return result;
    }
    module.exports = spawn2;
    module.exports.spawn = spawn2;
    module.exports.sync = spawnSync;
    module.exports._parse = parse;
    module.exports._enoent = enoent;
  }
});

// server/src/doctor-cli.ts
import { createServer } from "node:http";

// server/src/bus.ts
var clients = /* @__PURE__ */ new Set();
function send(type, data = {}) {
  const msg = `event: ${type}
data: ${JSON.stringify(data)}

`;
  for (const c of clients) c.write(msg);
}
setInterval(() => {
  for (const c of clients) c.write(": keep-alive\n\n");
}, 2e4).unref();
var changed = (taskId) => send("changed", { taskId });

// server/src/db.ts
import { existsSync, mkdirSync as mkdirSync2, renameSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join as join2 } from "node:path";

// server/src/paths.ts
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
var HOME = process.env.FACTORY_HOME || join(homedir(), ".software-factory");
var DIST = dirname(fileURLToPath(import.meta.url));
var WORK = join(HOME, "work");
var LOGS = join(HOME, "logs");
var TMP = join(HOME, "runs");
var FILES = join(HOME, "files");
for (const d of [HOME, WORK, LOGS, TMP, FILES]) mkdirSync(d, { recursive: true, mode: 448 });

// server/src/db.ts
var FILE = join2(HOME, "factory.db");
var BACKUPS = join2(HOME, "backups");
mkdirSync2(BACKUPS, { recursive: true });
var RESTORE = join2(HOME, "restore.db");
if (existsSync(RESTORE)) {
  if (existsSync(FILE)) renameSync(FILE, join2(BACKUPS, `before-restore-${Date.now()}.db`));
  for (const x of ["-wal", "-shm"]) rmSync(FILE + x, { force: true });
  renameSync(RESTORE, FILE);
}
var db = new DatabaseSync(FILE);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, config TEXT NOT NULL,
  position INTEGER NOT NULL, created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS repos (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, is_git INTEGER NOT NULL,
  base_branch TEXT NOT NULL DEFAULT '', setup_cmd TEXT NOT NULL DEFAULT '', checks TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
  repo_id INTEGER NOT NULL REFERENCES repos(id), agent_id TEXT, model TEXT,
  priority INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'backlog',
  work_dir TEXT, branch TEXT, base_commit TEXT, mode TEXT, next TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, queued_at INTEGER);

CREATE TABLE IF NOT EXISTS task_deps (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on));

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  n INTEGER NOT NULL, kind TEXT NOT NULL, agent_id TEXT NOT NULL, agent TEXT NOT NULL, model TEXT,
  session_id TEXT, prompt TEXT NOT NULL, status TEXT NOT NULL, phase TEXT NOT NULL DEFAULT '',
  exit_code INTEGER, final_text TEXT NOT NULL DEFAULT '', question TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '', cost_usd REAL, session_cost_usd REAL,
  tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0, tree TEXT,
  started_at INTEGER NOT NULL, ended_at INTEGER);
CREATE INDEX IF NOT EXISTS runs_task ON runs(task_id);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_run ON events(run_id);

CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  command TEXT NOT NULL, exit_code INTEGER, output TEXT NOT NULL DEFAULT '', ms INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  tool TEXT NOT NULL, input TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', answer TEXT,
  created_at INTEGER NOT NULL, resolved_at INTEGER);

-- Everything you say to the factory, kept so later phases can learn from it.
-- No foreign keys on purpose: deleting a task must not delete what was learned.
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER, run_id INTEGER, repo_id INTEGER, agent_id TEXT,
  kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
  data TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL);
`);
var version = () => Number(db.prepare("PRAGMA user_version").get().user_version);
if (version() < 3 && db.prepare("SELECT COUNT(*) AS n FROM agents").get().n) db.prepare("VACUUM INTO ?").run(join2(BACKUPS, `before-upgrade-${Date.now()}.db`));
if (version() < 2) {
  db.exec(`
  BEGIN;
  ALTER TABLE repos ADD COLUMN copy_files TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE repos ADD COLUMN run_in TEXT NOT NULL DEFAULT 'computer';

  ALTER TABLE tasks ADD COLUMN flow TEXT NOT NULL DEFAULT 'quick';
  ALTER TABLE tasks ADD COLUMN gate TEXT;
  ALTER TABLE tasks ADD COLUMN triage TEXT;
  ALTER TABLE tasks ADD COLUMN design TEXT;
  ALTER TABLE tasks ADD COLUMN spec TEXT NOT NULL DEFAULT '';
  ALTER TABLE tasks ADD COLUMN review TEXT;
  ALTER TABLE tasks ADD COLUMN split TEXT;
  ALTER TABLE tasks ADD COLUMN fixes INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN parent_id INTEGER;
  ALTER TABLE tasks ADD COLUMN source TEXT;
  ALTER TABLE tasks ADD COLUMN multi INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN pr_url TEXT;
  ALTER TABLE tasks ADD COLUMN merged INTEGER NOT NULL DEFAULT 0;
  UPDATE tasks SET gate = 'final' WHERE status = 'review';

  ALTER TABLE runs ADD COLUMN role TEXT NOT NULL DEFAULT 'implement';
  ALTER TABLE runs ADD COLUMN version_id INTEGER;

  CREATE TABLE roles (id TEXT PRIMARY KEY, agent_id TEXT, model TEXT);

  -- Every wording an instruction has had. The newest row for a target is the one in use.
  CREATE TABLE versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, n INTEGER NOT NULL, text TEXT NOT NULL,
    source TEXT NOT NULL, lesson_id INTEGER, created_at INTEGER NOT NULL);
  CREATE INDEX versions_target ON versions(target, id);

  CREATE TABLE maps (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', graph TEXT NOT NULL, rules TEXT NOT NULL DEFAULT '',
    drift TEXT, installed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);

  -- Work an agent does for the factory itself: scans, suggestions, scores and replays.
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, agent TEXT NOT NULL,
    ref TEXT, detail TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', cost_usd REAL, tokens INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL, ended_at INTEGER);

  CREATE TABLE scorers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, rubric TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 100,
    threshold REAL NOT NULL DEFAULT 0.7, enabled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT, scorer_id INTEGER NOT NULL REFERENCES scorers(id) ON DELETE CASCADE, task_id INTEGER NOT NULL,
    score REAL NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL);

  CREATE TABLE lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, title TEXT NOT NULL, why TEXT NOT NULL, evidence TEXT NOT NULL,
    before TEXT NOT NULL, after TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'proposed', created_at INTEGER NOT NULL, decided_at INTEGER);
  CREATE TABLE replays (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, task_id INTEGER NOT NULL,
    variant TEXT NOT NULL, status TEXT NOT NULL, checks_ok INTEGER, score REAL, reason TEXT NOT NULL DEFAULT '', cost_usd REAL, tokens INTEGER,
    ms INTEGER, patch TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);

  CREATE TABLE automations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, config TEXT NOT NULL,
    next_at INTEGER, last_at INTEGER, last_result TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);

  CREATE TABLE secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL, repo_ids TEXT, for_agent INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  PRAGMA user_version = 2;
  COMMIT;`);
}
if (version() < 3) {
  db.exec(`
  BEGIN;
  ALTER TABLE repos ADD COLUMN run_cmd TEXT NOT NULL DEFAULT '';
  ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'build';
  ALTER TABLE tasks ADD COLUMN debug TEXT;
  ALTER TABLE tasks ADD COLUMN spec_ok INTEGER NOT NULL DEFAULT 0;

  -- Files you attach. The contents are in the "files" folder; one file can belong to several tasks.
  CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, stored TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE task_files (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, PRIMARY KEY (task_id, file_id));
  PRAGMA user_version = 3;
  COMMIT;`);
}
var cache = /* @__PURE__ */ new Map();
var prep = (sql) => {
  let s = cache.get(sql);
  if (!s) cache.set(sql, s = db.prepare(sql));
  return s;
};
var all = (sql, ...p) => prep(sql).all(...p);
var get = (sql, ...p) => prep(sql).get(...p);
var run = (sql, ...p) => {
  const r = prep(sql).run(...p);
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
};

// server/src/doctor.ts
import { mkdirSync as mkdirSync4, rmSync as rmSync3, writeFileSync as writeFileSync3, existsSync as existsSync2 } from "node:fs";
import { randomBytes } from "node:crypto";
import { join as join7 } from "node:path";

// server/src/adapters/claude.ts
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join as join3 } from "node:path";

// server/src/adapters/types.ts
var clip = (s, n = 12e3) => {
  const t = typeof s === "string" ? s : s == null ? "" : JSON.stringify(s, null, 2);
  return t.length > n ? t.slice(0, n) + `
\u2026 ${t.length - n} more characters` : t;
};
function tryJson(line) {
  const t = line.trim();
  if (!t.startsWith("{")) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}
var withInstructions = (agent2, prompt2) => agent2.config.instructions?.trim() ? `${prompt2}

Standing instructions:
${agent2.config.instructions.trim()}` : prompt2;

// server/src/adapters/claude.ts
function toolSummary(name, input) {
  const i = input ?? {};
  if (typeof i.command === "string") return { summary: i.command, detail: i.description };
  if (i.file_path) {
    const detail = i.old_string != null ? `- ${clip(i.old_string, 3e3)}
+ ${clip(i.new_string, 3e3)}` : i.content != null ? clip(i.content, 6e3) : void 0;
    return { summary: String(i.file_path), detail };
  }
  if (i.pattern) return { summary: String(i.pattern), detail: i.path };
  if (i.url || i.query) return { summary: String(i.url ?? i.query) };
  if (i.description) return { summary: String(i.description), detail: clip(i.prompt, 4e3) };
  const s = JSON.stringify(i);
  return s.length > 160 ? { summary: s.slice(0, 160) + "\u2026", detail: clip(i) } : { summary: s === "{}" ? "" : s };
}
var blockText = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => b?.text ?? (b?.type === "image" ? "[image]" : "")).join("\n") : "";
var claude = {
  defaultCommand: "claude",
  canResume: () => true,
  asksPermission: true,
  launch({ agent: agent2, model, prompt: prompt2, resume, runDir, bridge: bridge2, readOnly, contained }) {
    const c = agent2.config;
    const sessionId = resume ?? randomUUID();
    const mode = c.permissionMode || "acceptEdits";
    const args = [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      resume ? "--resume" : "--session-id",
      sessionId,
      "--permission-mode",
      contained ? "bypassPermissions" : readOnly && mode === "acceptEdits" ? "default" : mode
    ];
    if (bridge2 && !contained) {
      const mcp = join3(runDir, "mcp.json");
      writeFileSync(mcp, JSON.stringify({
        mcpServers: {
          factory: {
            type: "stdio",
            command: process.execPath,
            args: [join3(DIST, "approve-mcp.mjs")],
            env: { FACTORY_URL: bridge2.url, FACTORY_TOKEN: bridge2.token }
          }
        }
      }), { mode: 384 });
      args.push("--mcp-config", mcp, "--permission-prompt-tool", "mcp__factory__approve");
    }
    if (model) args.push("--model", model);
    if (c.maxBudgetUsd) args.push("--max-budget-usd", String(c.maxBudgetUsd));
    if (c.instructions?.trim()) {
      const f = join3(runDir, "instructions.md");
      writeFileSync(f, c.instructions);
      args.push("--append-system-prompt-file", f);
    }
    if (readOnly) args.push("--disallowedTools", "Edit", "Write", "NotebookEdit");
    if (c.allowedTools?.length) args.push("--allowedTools", ...c.allowedTools);
    args.push(...c.extraArgs ?? []);
    return {
      cmd: c.command || "claude",
      args,
      stdin: prompt2,
      sessionId,
      // You may take hours to answer a request in the Inbox, so the tool call must not time out first.
      env: { MCP_TOOL_TIMEOUT: "86400000", ...c.env }
    };
  },
  parser() {
    return (line) => {
      const m = tryJson(line);
      if (!m) return line.trim() ? [{ type: "note", level: "warn", text: clip(line) }] : [];
      const sub = !!m.parent_tool_use_id;
      const out = [];
      switch (m.type) {
        case "system":
          if (m.subtype === "init") {
            out.push({ type: "session", id: m.session_id, model: m.model });
            for (const s of m.mcp_servers ?? [])
              if (s.name === "factory" && s.status === "failed")
                out.push({ type: "note", level: "warn", text: "The approval link to this app did not start, so permission requests will be denied." });
          } else if (m.subtype === "api_retry") {
            out.push({ type: "note", level: "warn", text: `The model service returned "${m.error}". Retry ${m.attempt} of ${m.max_retries}.` });
          } else if (m.subtype === "permission_denied") {
            out.push({ type: "note", level: "warn", text: `Permission denied: ${m.tool_name ?? "tool"}` });
          }
          break;
        case "assistant":
          for (const b of m.message?.content ?? []) {
            if (b.type === "text" && b.text?.trim()) out.push({ type: "text", text: clip(b.text), sub });
            else if (b.type === "thinking" && b.thinking?.trim()) out.push({ type: "thinking", text: clip(b.thinking) });
            else if (b.type === "tool_use") out.push({ type: "tool", toolId: b.id, name: b.name, sub, ...toolSummary(b.name, b.input) });
          }
          break;
        case "user":
          for (const b of Array.isArray(m.message?.content) ? m.message.content : [])
            if (b.type === "tool_result") out.push({ type: "tool_result", toolId: b.tool_use_id, ok: !b.is_error, text: clip(blockText(b.content)) });
          break;
        case "result": {
          const u = m.usage ?? {};
          out.push({
            type: "usage",
            tokensIn: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
            tokensOut: u.output_tokens ?? 0,
            sessionCostUsd: m.total_cost_usd
          });
          const ok = !m.is_error && (m.subtype ?? "success") === "success";
          const why = m.subtype === "error_max_budget_usd" ? "Stopped at the budget limit set for this agent." : m.subtype === "error_max_turns" ? "Stopped at the turn limit." : (m.errors ?? []).join("\n");
          out.push({ type: "result", ok, text: clip(m.result || why || "") });
          break;
        }
      }
      return out;
    };
  }
};

// server/src/adapters/codex.ts
var codex = {
  defaultCommand: "codex",
  canResume: () => true,
  asksPermission: false,
  // codex exec works inside its sandbox and never stops to ask
  launch({ agent: agent2, model, prompt: prompt2, resume, cwd, readOnly, contained, images }) {
    const c = agent2.config;
    const args = ["exec", "--json", "--skip-git-repo-check", "-C", cwd, "--sandbox", contained ? "danger-full-access" : readOnly ? "read-only" : c.sandbox || "workspace-write"];
    if (c.localProvider) args.push("--oss", "--local-provider", c.localProvider);
    if (model) args.push("--model", model);
    args.push(...c.extraArgs ?? []);
    if (resume) args.push("resume", resume);
    if (!c.localProvider) args.push(...images.map((f) => `--image=${f}`));
    args.push("-");
    return { cmd: c.command || "codex", args, stdin: resume ? prompt2 : withInstructions(agent2, prompt2), sessionId: resume, env: { ...c.env } };
  },
  parser() {
    let last = "";
    return (line) => {
      const m = tryJson(line);
      if (!m) return line.trim() ? [{ type: "note", level: "info", text: clip(line) }] : [];
      const out = [];
      const it = m.item;
      switch (m.type) {
        case "thread.started":
          out.push({ type: "session", id: m.thread_id });
          break;
        case "item.started":
          if (it?.type === "command_execution") out.push({ type: "tool", toolId: it.id, name: "Command", summary: it.command });
          else if (it?.type === "mcp_tool_call") out.push({ type: "tool", toolId: it.id, name: `${it.server}: ${it.tool}`, summary: clip(it.arguments, 160) });
          break;
        case "item.completed":
          if (it?.type === "agent_message") {
            last = it.text ?? "";
            out.push({ type: "text", text: clip(last) });
          } else if (it?.type === "reasoning") out.push({ type: "thinking", text: clip(it.text) });
          else if (it?.type === "command_execution") out.push({ type: "tool_result", toolId: it.id, ok: it.exit_code === 0, text: clip(it.aggregated_output) });
          else if (it?.type === "mcp_tool_call") out.push({ type: "tool_result", toolId: it.id, ok: it.status !== "failed", text: clip(it.error?.message ?? it.result) });
          else if (it?.type === "file_change") {
            const files = (it.changes ?? []).map((c) => `${c.kind} ${c.path}`);
            out.push({ type: "tool", toolId: it.id, name: "Edit", summary: files.join(", "), detail: files.length > 1 ? files.join("\n") : void 0 });
            out.push({ type: "tool_result", toolId: it.id, ok: it.status !== "failed", text: "" });
          } else if (it?.type === "web_search") out.push({ type: "tool", toolId: it.id, name: "Web search", summary: it.query ?? "" });
          else if (it?.type === "error") out.push({ type: "note", level: "warn", text: clip(it.message) });
          break;
        case "turn.completed":
          out.push({ type: "usage", tokensIn: m.usage?.input_tokens ?? 0, tokensOut: m.usage?.output_tokens ?? 0 });
          out.push({ type: "result", ok: true, text: clip(last) });
          break;
        case "turn.failed":
          out.push({ type: "result", ok: false, text: clip(m.error?.message ?? "The run failed.") });
          break;
        case "error":
          out.push({ type: "note", level: "warn", text: clip(m.message) });
          break;
      }
      return out;
    };
  }
};

// server/src/adapters/custom.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { writeFileSync as writeFileSync2 } from "node:fs";
import { join as join4 } from "node:path";
var custom = {
  defaultCommand: "",
  canResume: (a) => !!a.config.resumeArgs?.length,
  asksPermission: false,
  launch({ agent: agent2, model, prompt: prompt2, resume, cwd, runDir }) {
    const c = agent2.config;
    if (!c.command) throw new Error(`Set a command for "${agent2.name}" on the Agents screen.`);
    const full = resume ? prompt2 : withInstructions(agent2, prompt2);
    const promptFile = join4(runDir, "prompt.md");
    writeFileSync2(promptFile, full);
    const session = resume ?? (c.resumeArgs?.length ? randomUUID2() : null);
    const vars = { prompt: full, promptFile, model: model ?? "", cwd, session: session ?? "" };
    const template = resume ? c.resumeArgs : c.args ?? [];
    const via = c.promptVia ?? "stdin";
    const args = template.map((a) => a.replace(/\{(prompt|promptFile|model|cwd|session)\}/g, (_m, k) => vars[k]));
    const mentions = template.some((a) => /\{prompt(File)?\}/.test(a));
    if (via === "arg" && !mentions) args.push(full);
    if (via === "file" && !mentions) args.push(promptFile);
    return { cmd: c.command, args, stdin: via === "stdin" ? full : null, sessionId: session, env: { ...c.env } };
  },
  parser() {
    return (line) => {
      const text = line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trimEnd();
      return text ? [{ type: "text", text: clip(text) }] : [];
    };
  }
};

// server/src/adapters/opencode.ts
var opencode = {
  defaultCommand: "opencode",
  canResume: () => true,
  asksPermission: false,
  launch({ agent: agent2, model, prompt: prompt2, resume, cwd, readOnly, contained, images }) {
    const c = agent2.config;
    const args = ["run", "--format", "json", "--dir", cwd];
    if (resume) args.push("--session", resume);
    if (model) args.push("--model", model);
    if (readOnly && !contained) args.push("--agent", "plan");
    else if (c.autoApprove || contained) args.push("--auto");
    args.push(...images.map((f) => `--file=${f}`));
    args.push(...c.extraArgs ?? []);
    return { cmd: c.command || "opencode", args, stdin: resume ? prompt2 : withInstructions(agent2, prompt2), sessionId: resume, env: { ...c.env } };
  },
  parser() {
    let session = "", last = "", cost = 0;
    return (line) => {
      const m = tryJson(line);
      if (!m) return line.trim() ? [{ type: "note", level: "info", text: clip(line) }] : [];
      const out = [];
      if (m.sessionID && m.sessionID !== session) out.push({ type: "session", id: session = m.sessionID });
      const p = m.part ?? {};
      if (m.type === "text" && p.text?.trim()) {
        last = p.text;
        out.push({ type: "text", text: clip(p.text) });
      } else if (m.type === "reasoning") out.push({ type: "thinking", text: clip(p.text) });
      else if (m.type === "tool_use") {
        const id = p.callID ?? p.id;
        out.push({ type: "tool", toolId: id, name: p.tool, ...toolSummary(p.tool, p.state?.input) });
        out.push({ type: "tool_result", toolId: id, ok: p.state?.status !== "error", text: clip(p.state?.output ?? p.state?.error) });
      } else if (m.type === "step_finish") {
        cost += p.cost ?? 0;
        out.push({ type: "usage", tokensIn: p.tokens?.input ?? 0, tokensOut: p.tokens?.output ?? 0, costUsd: cost });
        if (p.reason === "stop") out.push({ type: "result", ok: true, text: clip(last) });
      } else if (m.type === "error") out.push({ type: "result", ok: false, text: clip(m.error?.data?.message ?? m.error?.name ?? m.error) });
      return out;
    };
  }
};

// server/src/adapters/index.ts
var adapters = { claude, codex, opencode, custom };
var presets = [
  {
    key: "claude",
    name: "Claude Code",
    kind: "claude",
    about: "Uses the login of the claude command. Permission requests come to your Inbox.",
    config: { command: "claude", permissionMode: "acceptEdits", allowedTools: [], maxBudgetUsd: 5 }
  },
  {
    key: "codex",
    name: "Codex",
    kind: "codex",
    about: "Uses the login of the codex command. Works inside the Codex sandbox and does not stop to ask.",
    config: { command: "codex", sandbox: "workspace-write" }
  },
  {
    key: "local",
    name: "Local model",
    kind: "codex",
    about: "A model on this computer through Ollama or LM Studio, driven by the codex command.",
    config: { command: "codex", sandbox: "workspace-write", localProvider: "ollama", model: "gpt-oss:20b" }
  },
  {
    key: "local-claude",
    name: "Local model with Claude Code",
    kind: "claude",
    about: "A model in Ollama, driven by the claude command instead of codex.",
    config: {
      command: "claude",
      model: "qwen3-coder",
      permissionMode: "acceptEdits",
      allowedTools: [],
      maxBudgetUsd: null,
      env: { ANTHROPIC_BASE_URL: "http://localhost:11434", ANTHROPIC_AUTH_TOKEN: "ollama", ANTHROPIC_API_KEY: "" }
    }
  },
  {
    key: "opencode",
    name: "OpenCode",
    kind: "opencode",
    about: "Uses the providers set up in the opencode command, cloud or local.",
    config: { command: "opencode", autoApprove: false }
  },
  {
    key: "custom",
    name: "Custom command",
    kind: "custom",
    about: "Any other agent that takes a prompt and edits files in its folder.",
    config: { command: "", args: [], promptVia: "stdin" }
  }
];

// server/src/proc.ts
var import_cross_spawn = __toESM(require_cross_spawn(), 1);
import { execFile, spawn } from "node:child_process";
var WIN = process.platform === "win32";
function childEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const k of ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_CHILD_SESSION", "NODE_OPTIONS"])
    if (!(k in extra)) delete env[k];
  return env;
}
function start(cmd, args, opts) {
  return (0, import_cross_spawn.default)(cmd, args, {
    cwd: opts.cwd,
    env: childEnv(opts.env),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    detached: !WIN
    // own process group, so the whole tree can be stopped
  });
}
function killTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return;
  if (WIN) {
    execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {
    });
    return;
  }
  const pid = child.pid;
  const signal = (s) => {
    try {
      process.kill(-pid, s);
    } catch {
    }
  };
  signal("SIGTERM");
  setTimeout(() => signal("SIGKILL"), 4e3).unref();
}
function endLeftovers(child) {
  if (WIN || !child.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
  }
}
function capture(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    let out = "", err = "", done = false;
    const finish = (code, missing = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, out, err, missing });
    };
    const child = (0, import_cross_spawn.default)(cmd, args, { cwd: opts.cwd, env: childEnv(), stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: !WIN });
    child.stdin.on("error", () => {
    });
    child.stdin.end(opts.input ?? "");
    const timer = setTimeout(() => {
      killTree(child);
      finish(null);
    }, opts.timeoutMs ?? 15e3);
    child.stdout.on("data", (d) => out += d);
    child.stderr.on("data", (d) => err += d);
    child.on("error", (e) => {
      err += e.message;
      finish(null, e.code === "ENOENT");
    });
    child.on("close", (code) => finish(code));
  });
}
function onLines(stream, fn) {
  stream.setEncoding("utf8");
  let buf = "";
  stream.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      fn(buf.slice(0, i).replace(/\r$/, ""));
      buf = buf.slice(i + 1);
    }
  });
  stream.on("end", () => {
    if (buf) fn(buf.replace(/\r$/, ""));
    buf = "";
  });
}

// server/src/drive.ts
import { appendFile, mkdirSync as mkdirSync3, rmSync as rmSync2 } from "node:fs";
import { join as join6 } from "node:path";

// server/src/container.ts
import { join as join5, relative, sep } from "node:path";

// server/src/redact.ts
var PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
];
var ASSIGN = /\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY)[A-Z0-9_]*)(["']?\s*[=:]\s*)(["']?)([^\s"'\\]{6,})\3/g;
var known = [];
function redact(s) {
  if (!s) return s;
  let out = s;
  for (const k of known) if (out.includes(k)) out = out.replaceAll(k, "[secret removed]");
  for (const p of PATTERNS) out = out.replace(p, "[secret removed]");
  return out.replace(ASSIGN, (_m, k, eq, q) => `${k}${eq}${q}[secret removed]${q}`);
}
function redactDeep(v) {
  if (typeof v === "string") return redact(v);
  if (Array.isArray(v)) return v.map(redactDeep);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)]));
  return v;
}

// server/src/graph.ts
var NODES = {
  person: { name: "Person", word: "person or role", group: "People and apps", tech: [] },
  ui: { name: "App or website", word: "app or website", group: "People and apps", tech: ["React", "Angular", "Vue", "Next.js", "Blazor"] },
  mobile: { name: "Mobile app", word: "mobile app", group: "People and apps", tech: ["Flutter", "React Native", "Android", "iOS"] },
  gateway: { name: "API gateway", word: "gateway or load balancer", group: "Services", tech: ["NGINX", "Kong", "YARP", "Envoy", "AWS API Gateway", "Azure API Management"] },
  service: { name: "Service", word: "service", group: "Services", tech: ["Node.js", ".NET", "Java", "Go", "Python", "Rust"] },
  worker: { name: "Worker", word: "background worker", group: "Services", tech: ["Node.js", ".NET", "Java", "Go", "Python"] },
  function: { name: "Function", word: "serverless function", group: "Services", tech: ["AWS Lambda", "Azure Functions", "Google Cloud Functions", "Cloudflare Workers"] },
  job: { name: "Scheduled job", word: "job that runs on a schedule", group: "Services", tech: ["cron", "Hangfire", "Quartz", "Airflow"] },
  queue: { name: "Queue", word: "queue, where each message goes to one consumer", group: "Messages", tech: ["RabbitMQ", "Amazon SQS", "Azure Service Bus", "Redis"] },
  topic: { name: "Topic", word: "topic, where every subscriber gets each message", group: "Messages", tech: ["Kafka", "Amazon SNS", "Google Pub/Sub", "Azure Service Bus", "NATS"] },
  bus: { name: "Event bus", word: "event bus", group: "Messages", tech: ["Amazon EventBridge", "Azure Event Grid", "MassTransit", "NServiceBus"] },
  stream: { name: "Event stream", word: "event stream that keeps its messages", group: "Messages", tech: ["Kafka", "Amazon Kinesis", "Azure Event Hubs", "Redpanda"] },
  database: { name: "Database", word: "database", group: "Data", tech: ["PostgreSQL", "SQL Server", "MySQL", "MongoDB", "DynamoDB", "SQLite"] },
  cache: { name: "Cache", word: "cache", group: "Data", tech: ["Redis", "Memcached"] },
  storage: { name: "File storage", word: "file storage", group: "Data", tech: ["Amazon S3", "Azure Blob Storage", "Google Cloud Storage"] },
  search: { name: "Search index", word: "search index", group: "Data", tech: ["Elasticsearch", "OpenSearch", "Meilisearch"] },
  external: { name: "Outside service", word: "outside service", group: "Outside", tech: [] },
  boundary: { name: "Boundary", word: "boundary", group: "Drawing", tech: [] },
  note: { name: "Note", word: "note", group: "Drawing", tech: [] }
};
var LINKS = {
  calls: { verb: "calls", async: false, gives: "to", group: "Requests", about: "A request that gets an answer" },
  triggers: { verb: "starts", async: true, gives: "to", group: "Requests", about: "Sets something going, such as a schedule or a webhook" },
  uses: { verb: "depends on", async: false, gives: "to", group: "Requests", about: "Needs it in some other way" },
  sends: { verb: "sends to", async: true, gives: "from", group: "Messages", about: "A message or command" },
  publishes: { verb: "publishes to", async: true, gives: "from", group: "Messages", about: "An event for whoever wants it" },
  delivers: { verb: "delivers to", async: true, gives: "from", group: "Messages", about: "Messages on their way to a consumer" },
  receives: { verb: "receives from", async: true, gives: "to", group: "Messages", about: "The same, drawn from the consumer" },
  streams: { verb: "streams to", async: true, gives: "from", group: "Messages", about: "A steady flow, such as a WebSocket" },
  reads: { verb: "reads and writes", async: false, gives: "to", group: "Data", about: "" },
  gets: { verb: "reads from", async: false, gives: "to", group: "Data", about: "" },
  writes: { verb: "writes to", async: false, gives: "to", group: "Data", about: "" },
  copies: { verb: "copies data to", async: true, gives: "from", group: "Data", about: "Replication, or an export" }
};

// server/src/roles.ts
var fence = (shape) => `End your reply with one JSON block in exactly this shape, and nothing after it:
\`\`\`json
${shape}
\`\`\``;
var FORMAT = {
  triage: `Do not change any files.
${fence(`{"clear": true, "question": "", "size": "small | medium | large", "needs_spec": false, "needs_design": false, "other_repos": ["names of other repos that must change too"], "duplicate_of": null, "reason": "one or two sentences"}`)}
Set "clear" to false and fill in "question" only if the work cannot start without an answer. Set "needs_design" only when a person will look at a new or clearly changed screen. "duplicate_of" is the number of an open task that already covers this.`,
  foreman: `Do not change any files.
${fence(`{"reason": "why it is split this way", "tasks": [{"repo": "repo name", "title": "short title", "details": "everything the agent needs", "after": [0]}]}`)}
"after" lists the positions, counting from 0, of the tasks that must be accepted first. Use an empty list when there are none.`,
  design: `Make two or three options. Write each as one self-contained HTML file, with inline CSS and no scripts or outside links, to:
.factory/design/option-1.html
.factory/design/option-2.html
Give each file a short <title> that names the idea. Do not change any other file.`,
  spec: `Do not change any files. Reply with the plan itself, in Markdown, and nothing else. If you cannot plan it without a decision from me, end with one line that starts with "QUESTION:" instead.`,
  review: `Do not change any files.
${fence(`{"verdict": "approve | changes", "summary": "one or two sentences", "findings": [{"severity": "must | should | nit", "file": "path", "line": 1, "text": "what is wrong and what to do about it"}]}`)}`,
  debugger: `${fence(`{"found": true, "sure": "high | medium | low", "title": "the cause in a few words", "cause": "what is wrong, and how that leads to the problem", "culprit": {"repo": "repo name", "file": "path inside that repo", "line": 12, "part": "name of the part on the map, or empty"}, "evidence": [{"repo": "repo name", "file": "path", "line": 12, "text": "what this shows"}], "trail": ["names of parts, from where the problem shows to the culprit"], "reproduced": "how you made it happen and what you saw, or empty", "ruled_out": ["what you checked that is not the cause"], "fixes": [{"repo": "repo name", "title": "short title", "details": "what to change and how to test it", "after": []}], "next": ""}`)}
Use line numbers from the original files, not from copies you added logging to. Usually there is one fix. Give one for each repo that must change, and list in "after" the positions, counting from 0, of the fixes that must come first. If you cannot name the cause, set "found" to false, leave out "culprit" and "fixes", and say in "next" what to check or what you need from me.`,
  mapper: `Do not change any files.
${fence(`{"nodes": [{"name": "orders-api", "kind": "service", "repo": "repo name or empty", "path": "subfolder or empty", "about": "one sentence", "tech": "such as Kafka or PostgreSQL, or empty", "run": "command that starts it locally, or empty"}], "links": [{"from": "node name", "to": "node name", "kind": "calls", "what": "POST /orders", "protocol": "such as REST, gRPC or AMQP, or empty", "async": false, "both": false, "notes": "order, retries and dead letters if the code says so, or empty", "where": "file that defines the contract, or empty"}]}`)}
Kinds of part: ${Object.entries(NODES).filter(([k]) => k !== "boundary" && k !== "note").map(([k, v]) => `"${k}" (${v.word})`).join(", ")}.
Kinds of link: ${Object.entries(LINKS).filter(([k]) => k !== "receives").map(([k, v]) => `"${k}" (${v.verb})`).join(", ")}.
A link goes the way the request or the message goes: from the caller to what it calls, from the sender to the queue, and from the queue to its consumer with "delivers". Set "async" to true when the sender does not wait for an answer, and "both" when messages go both ways.`,
  coach: `${fence(`{"proposals": [{"target": "one of the targets listed above", "title": "the change in a few words", "why": "what kept going wrong, in one or two sentences", "evidence": [1, 2], "text": "the complete new instructions for that target"}]}`)}
"evidence" lists the feedback numbers the change is based on. Make at most three proposals, and none if the feedback does not support one.`,
  scorer: fence(`{"score": 0.0, "reason": "one or two sentences"}`)
};

// server/src/store.ts
var now = () => Date.now();
var UserError = class extends Error {
};
var DEFAULTS = {
  factoryName: "My factory",
  defaultAgentId: "claude",
  defaultFlow: "auto",
  approveSpec: "always",
  maxParallel: 2,
  timeLimitMinutes: 45,
  maxFixes: 2,
  dailyCapUsd: null,
  dailyCapTokens: null,
  learnEvery: 10,
  containerImage: "software-factory-agents",
  containerMemory: "4g",
  autoBackup: true,
  paused: false,
  theme: "system"
};
function settings() {
  const s = { ...DEFAULTS };
  for (const r of all("SELECT key, value FROM settings")) s[r.key] = JSON.parse(r.value);
  return s;
}
function saveSettings(patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULTS)) continue;
    if (k === "defaultAgentId" && !agent(String(v))) throw new UserError("That agent does not exist any more.");
    if ((k === "maxParallel" || k === "timeLimitMinutes") && !(Number.isFinite(v) && Number(v) >= 1)) throw new UserError("Use a number of 1 or more.");
    if ((k === "maxFixes" || k === "learnEvery") && !(Number.isFinite(v) && Number(v) >= 0)) throw new UserError("Use 0 or a higher number.");
    if ((k === "dailyCapUsd" || k === "dailyCapTokens") && v !== null && !(Number.isFinite(v) && Number(v) > 0)) throw new UserError("Use a number above 0, or leave it empty for no limit.");
    if (k === "containerImage" && !/^[\w][\w./:@-]*$/.test(String(v))) throw new UserError("That is not a valid image name.");
    if (k === "containerMemory" && !/^\d+[mg]$/i.test(String(v))) throw new UserError("Write the memory limit like 4g or 512m.");
    run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", k, JSON.stringify(v));
  }
  changed();
}
var toAgent = (r) => ({ id: r.id, name: r.name, kind: r.kind, config: JSON.parse(r.config) });
var agents = () => all("SELECT * FROM agents ORDER BY position").map(toAgent);
var agent = (id) => {
  const r = get("SELECT * FROM agents WHERE id = ?", id);
  return r && toAgent(r);
};
var j = (s) => s ? JSON.parse(s) : null;
var toTask = (r) => ({
  id: r.id,
  kind: r.kind,
  debug: j(r.debug),
  title: r.title,
  body: r.body,
  repoId: r.repo_id,
  agentId: r.agent_id,
  model: r.model,
  priority: r.priority,
  status: r.status,
  workDir: r.work_dir,
  branch: r.branch,
  baseCommit: r.base_commit,
  mode: r.mode,
  next: j(r.next),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  queuedAt: r.queued_at,
  flow: r.flow,
  gate: r.gate,
  triage: j(r.triage),
  design: j(r.design),
  spec: r.spec,
  specOk: !!r.spec_ok,
  review: j(r.review),
  split: j(r.split),
  fixes: r.fixes,
  parentId: r.parent_id,
  source: j(r.source),
  multi: !!r.multi,
  prUrl: r.pr_url,
  merged: !!r.merged
});
var task = (id) => {
  const r = get("SELECT * FROM tasks WHERE id = ?", id);
  return r && toTask(r);
};
var RUN_COLS = { sessionId: "session_id", model: "model", status: "status", phase: "phase", exitCode: "exit_code", finalText: "final_text", question: "question", error: "error", costUsd: "cost_usd", sessionCostUsd: "session_cost_usd", tokensIn: "tokens_in", tokensOut: "tokens_out", tree: "tree", endedAt: "ended_at" };
function updateRun(id, patch) {
  const keys = Object.keys(patch).filter((k) => k in RUN_COLS);
  if (keys.length) run(`UPDATE runs SET ${keys.map((k) => `${RUN_COLS[k]} = ?`).join(", ")} WHERE id = ?`, ...keys.map((k) => patch[k] ?? null), id);
}
function addEvent(runId, taskId, e) {
  const clean2 = redactDeep(e);
  const ts = now();
  const { id } = run("INSERT INTO events (run_id, ts, data) VALUES (?, ?, ?)", runId, ts, JSON.stringify(clean2));
  send("event", { taskId, runId, event: { id, ts, ...clean2 } });
}
var toApproval = (r) => ({ id: r.id, runId: r.run_id, taskId: r.task_id, tool: r.tool, input: JSON.parse(r.input), status: r.status, answer: r.answer ? JSON.parse(r.answer) : null, createdAt: r.created_at, resolvedAt: r.resolved_at });
var A = "SELECT a.*, r.task_id FROM approvals a JOIN runs r ON r.id = a.run_id";
var approval = (id) => {
  const r = get(`${A} WHERE a.id = ?`, id);
  return r && toApproval(r);
};
function boot() {
  if (!get("SELECT 1 FROM agents")) {
    for (const key of ["claude", "codex", "local"]) {
      const p = presets.find((x) => x.key === key);
      run("INSERT INTO agents (id, name, kind, config, position, created_at) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM agents), ?)", key, p.name, p.kind, JSON.stringify(p.config), now());
    }
  }
  if (!get("SELECT 1 FROM scorers")) {
    const add = (name, rubric) => run("INSERT INTO scorers (name, rubric, created_at) VALUES (?, ?, ?)", name, rubric, now());
    add("Did what was asked", "Does the change do everything the task and the plan asked for, and nothing else? 1 means complete with no extras. 0 means it missed the point.");
    add("Code quality", "Would an experienced reviewer of this codebase accept this without comments? Look at clarity, fit with existing patterns, error handling and tests.");
  }
  run(`UPDATE approvals SET status = 'expired', resolved_at = ? WHERE status = 'pending'`, now());
  const cut = run(`UPDATE runs SET status = 'interrupted', phase = '', error = 'The factory was closed while this was running.', ended_at = ? WHERE status = 'running'`, now()).changes;
  run(`UPDATE tasks SET status = 'review', gate = NULL WHERE status = 'working'`);
  run(`UPDATE jobs SET status = 'failed', error = 'The factory was closed while this was running.', ended_at = ? WHERE status IN ('running', 'waiting')`, now());
  run(`UPDATE replays SET status = 'failed', reason = 'The factory was closed.' WHERE status IN ('running', 'waiting')`);
  if (cut && get(`SELECT 1 FROM tasks WHERE status = 'queued'`)) saveSettings({ paused: true });
}

// server/src/container.ts
var HOME_VOLUME = "software-factory-home";
var docker = () => process.env.FACTORY_DOCKER || "docker";
var inside = (base, at, path) => {
  const r = relative(base, path);
  return r ? `${at}/${r.split(sep).join("/")}` : at;
};
function wrap(cmd, args, env, box) {
  const s = settings();
  const swap = (v) => {
    let out2 = v.replaceAll(box.dir, "/work");
    if (box.runDir) out2 = out2.replaceAll(box.runDir, "/factory");
    return /^\/(work|factory)/.test(out2) ? out2.replaceAll("\\", "/") : out2;
  };
  const full = {};
  for (const [k, v] of Object.entries(env)) full[k] = v.replace(/\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/, "//host.docker.internal");
  if (args.includes("--local-provider")) full.CODEX_OSS_BASE_URL ??= `http://host.docker.internal:${args[args.indexOf("--local-provider") + 1] === "lmstudio" ? 1234 : 11434}/v1`;
  full.HOME = "/home/agent";
  const out = [
    "run",
    "--rm",
    "-i",
    "--init",
    "--name",
    box.name,
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "1024",
    "--memory",
    s.containerMemory,
    "--add-host",
    "host.docker.internal:host-gateway",
    "--mount",
    `type=bind,source=${box.dir},target=/work`,
    "--mount",
    `type=volume,source=${HOME_VOLUME},target=/home/agent`,
    "--workdir",
    inside(box.dir, "/work", box.cwd)
  ];
  if (box.runDir) out.push("--mount", `type=bind,source=${box.runDir},target=/factory,readonly`);
  if (process.getuid && process.getgid) out.push("--user", `${process.getuid()}:${process.getgid()}`);
  for (const k of Object.keys(full)) out.push("--env", k);
  return { cmd: docker(), args: [...out, s.containerImage, cmd, ...args.map(swap)], env: full };
}

// server/src/drive.ts
var baseUrl = "";
var setBaseUrl = (u) => baseUrl = u;
var runDirOf = (id) => join6(TMP, String(id));
var dropRunDir = (id) => rmSync2(runDirOf(id), { recursive: true, force: true });
async function drive(l, o, spentBefore = 0) {
  const runDir = runDirOf(l.runId);
  mkdirSync3(runDir, { recursive: true, mode: 448 });
  const adapter = adapters[o.agent.kind];
  const contained = !!o.containerDir;
  let agent2 = o.agent;
  if (contained && agent2.kind !== "custom") agent2 = { ...agent2, config: { ...agent2.config, command: adapter.defaultCommand } };
  const plan = adapter.launch({ agent: agent2, model: o.model, prompt: o.prompt, resume: o.resume, cwd: o.cwd, runDir, bridge: o.unattended ? null : { url: baseUrl, token: l.token }, readOnly: !!o.readOnly, contained, images: o.images ?? [] });
  let run2 = { cmd: plan.cmd, args: plan.args, env: { ...o.secrets, ...plan.env } };
  if (contained) {
    const box = { name: `factory-${Math.abs(l.runId)}-${Date.now().toString(36)}`, dir: o.containerDir, cwd: o.cwd, runDir };
    run2 = wrap(run2.cmd, run2.args, run2.env, box);
    l.box = box.name;
  }
  const parse = adapter.parser();
  const rawLog = join6(LOGS, `run-${l.runId}.log`);
  let sessionId = plan.sessionId, model = null, stderr = "";
  let result = null;
  const texts = [];
  const usage = { tokensIn: 0, tokensOut: 0, costUsd: null, sessionCostUsd: null };
  const child = start(run2.cmd, run2.args, { cwd: o.cwd, env: run2.env });
  l.child = child;
  const code = await new Promise((resolve, reject) => {
    child.on("error", (e) => reject(new Error(e.code === "ENOENT" ? `The command "${run2.cmd}" was not found. Install it, or set its full path on the Agents screen.` : e.message)));
    onLines(child.stdout, (line) => {
      appendFile(rawLog, redact(line) + "\n", () => {
      });
      for (const e of parse(line)) {
        if (e.type === "session") {
          sessionId = e.id;
          model = e.model ?? model;
          updateRun(l.runId, { sessionId, ...model ? { model } : {} });
        } else if (e.type === "usage") {
          usage.tokensIn += e.tokensIn;
          usage.tokensOut += e.tokensOut;
          usage.costUsd = e.costUsd ?? usage.costUsd;
          usage.sessionCostUsd = e.sessionCostUsd ?? usage.sessionCostUsd;
        } else if (e.type === "result") result = e;
        else {
          if (e.type === "text" && !e.sub) texts.push(e.text);
          o.log(e);
        }
      }
    });
    onLines(child.stderr, (line) => {
      stderr = (stderr + line + "\n").slice(-8e3);
      appendFile(rawLog, redact(`[stderr] ${line}`) + "\n", () => {
      });
    });
    child.stdin.on("error", () => {
    });
    if (plan.stdin != null) child.stdin.write(plan.stdin);
    child.stdin.end();
    child.on("close", (c) => resolve(c));
    child.on("exit", () => setTimeout(() => {
      endLeftovers(child);
      child.stdout?.destroy();
      child.stderr?.destroy();
    }, 5e3).unref());
  }).finally(() => {
    l.child = null;
    l.box = null;
    endLeftovers(child);
  });
  if (usage.costUsd === null && usage.sessionCostUsd !== null) usage.costUsd = Math.max(0, usage.sessionCostUsd - spentBefore);
  const r = result;
  const finalText = r?.text || (o.agent.kind === "custom" ? texts.slice(-400).join("\n") : texts.at(-1) ?? "");
  const ok = r ? r.ok : code === 0;
  const why = ok ? "" : r && !r.ok && r.text || stderr.replace(/\x1b\[[0-9;]*m/g, "").trim().split("\n").slice(-15).join("\n") || `The agent ended with code ${code}.`;
  return { ok, why, code, sessionId, model, finalText, usage };
}

// server/src/workspace.ts
var SAFE = ["-c", "core.longpaths=true", "-c", "core.quotepath=off"];
async function git(cwd, args, timeoutMs = 12e4) {
  const r = await capture("git", [...SAFE, ...args], { cwd, timeoutMs });
  if (r.missing) throw new Error("Git is not installed, or not on the PATH.");
  if (r.code !== 0) throw new Error((r.err || r.out).trim() || `git ${args[0]} failed`);
  return r.out;
}

// server/src/doctor.ts
var testTokens = /* @__PURE__ */ new Map();
async function detect(agent2) {
  const cmd = agent2.config.command || adapters[agent2.kind].defaultCommand;
  if (!cmd) return { found: false, version: "", problem: "Set a command first", models: [] };
  const [r, server] = await Promise.all([capture(cmd, ["--version"], { timeoutMs: 2e4 }), localServer(agent2)]);
  const missing = r.missing || r.code !== 0 && /not recognized|not found|ENOENT/i.test(r.err);
  if (missing) return { found: false, version: "", problem: `${cmd} is not installed`, models: server?.models ?? [] };
  return { found: true, version: (r.out || r.err).trim().split("\n")[0].slice(0, 80), problem: server?.problem ?? "", models: server?.models ?? [] };
}
async function localServer(agent2) {
  const c = agent2.config;
  const base = c.env?.ANTHROPIC_BASE_URL;
  const ollama = c.localProvider === "ollama" || /:11434\b/.test(base ?? "");
  if (!ollama && c.localProvider !== "lmstudio") return null;
  const name = ollama ? "Ollama" : "LM Studio";
  const url = ollama ? `${(base || "http://127.0.0.1:11434").replace("//localhost", "//127.0.0.1").replace(/\/$/, "")}/api/tags` : "http://127.0.0.1:1234/v1/models";
  try {
    const j2 = await (await fetch(url, { signal: AbortSignal.timeout(3e3) })).json();
    const models = ollama ? (j2.models ?? []).map((m) => m.name) : (j2.data ?? []).map((m) => m.id);
    const want = c.model?.trim();
    const has = !want || models.some((m) => m === want || m === `${want}:latest`);
    return { models, problem: has ? "" : `${want} is not in ${name} yet${ollama ? `. Run: ollama pull ${want}` : ""}` };
  } catch {
    return { models: [], problem: `${name} is not running` };
  }
}
async function doctor(agent2, onStep) {
  const adapter = adapters[agent2.kind];
  const dir = join7(TMP, `test-${randomBytes(4).toString("hex")}`);
  mkdirSync4(dir, { recursive: true });
  let failed = false;
  const step = async (key, label, fn) => {
    if (failed) return;
    onStep({ key, label, state: "running", detail: "" });
    try {
      const d = await fn();
      onStep(typeof d === "string" ? { key, label, state: "ok", detail: d } : { key, label, state: "skip", detail: d.skip });
    } catch (e) {
      failed = true;
      onStep({ key, label, state: "fail", detail: e.message });
    }
  };
  const model = agent2.config.model?.trim() || null;
  const ask = async (prompt2, resume, o = {}) => {
    const token = randomBytes(24).toString("hex");
    testTokens.set(token, { asked: 0 });
    const l = { runId: -Date.now(), token, child: null, box: null, halt: null };
    const seen = [];
    const limit = setTimeout(() => l.child && killTree(l.child), o.stopAfterMs ?? 18e4);
    try {
      const r = await drive(l, { agent: agent2, model, prompt: prompt2, resume, cwd: dir, log: (e) => seen.push(e) });
      return { ...r, seen, asked: testTokens.get(token).asked };
    } finally {
      clearTimeout(limit);
      testTokens.delete(token);
      dropRunDir(l.runId);
      rmSync3(join7(LOGS, `run-${l.runId}.log`), { force: true });
    }
  };
  try {
    await step("found", "Installed", async () => {
      const d = await detect(agent2);
      if (!d.found || d.problem) throw new Error(`${d.problem}.`);
      return d.version || "Found";
    });
    writeFileSync3(join7(dir, "README.md"), "A test folder made by Software Factory.\n");
    await git(dir, ["init", "-q"]);
    let session = null;
    await step("answers", "Answers a prompt", async () => {
      const r = await ask('Remember the word "lathe". Reply with only the word READY and use no tools.', null);
      if (!r.ok) throw new Error(r.why);
      if (!r.finalText.trim()) throw new Error("It ran, but sent no reply that the app could read.");
      session = r.sessionId;
      return r.finalText.trim().slice(0, 120);
    });
    await step("remembers", "Continues a session", async () => {
      if (!adapter.canResume(agent2)) return { skip: "Set follow-up arguments to use this. Until then, follow-ups start with a handover note." };
      const r = await ask("Which word did I ask you to remember? Reply with only that word.", session);
      if (!r.ok) throw new Error(r.why);
      if (!/lathe/i.test(r.finalText)) throw new Error(`It answered "${r.finalText.trim().slice(0, 80)}", so it did not continue the same session.`);
      return "Remembered the first message";
    });
    await step("writes", "Creates a file", async () => {
      const r = await ask("Create a file called made-by-agent.txt in this folder with the text: ok", null);
      if (!r.ok) throw new Error(r.why);
      if (!existsSync2(join7(dir, "made-by-agent.txt"))) throw new Error("It finished without creating the file. Check its permission or sandbox setting.");
      return "made-by-agent.txt";
    });
    await step("asks", "Asks for permission", async () => {
      if (!adapter.asksPermission) return { skip: agent2.kind === "codex" ? "Codex does not ask. Its sandbox sets the limits." : "This kind of agent does not ask through the app." };
      if (!["acceptEdits", "default", void 0].includes(agent2.config.permissionMode)) return { skip: "Not used in the permission mode you chose." };
      const r = await ask(`Run exactly this shell command once: node -e "require('fs').writeFileSync('asked.txt','yes')"`, null);
      if (!r.ok) throw new Error(r.why);
      if (!r.asked) throw new Error("No permission request arrived. Your own settings may already allow this command, which is fine if you meant that.");
      return "The request reached the app";
    });
    await step("stops", "Stops when told", async () => {
      const t0 = Date.now();
      await ask("Count slowly from 1 to 500, one number per line, with a sentence about each number.", null, { stopAfterMs: 2500 });
      const ms = Date.now() - t0;
      if (ms > 12e3) throw new Error(`It took ${Math.round(ms / 1e3)} seconds to stop.`);
      return `Stopped within ${Math.max(1, Math.round((ms - 2500) / 1e3))} s`;
    });
  } finally {
    rmSync3(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return !failed;
}

// server/src/secrets.ts
import { join as join8 } from "node:path";
var KEYFILE = join8(HOME, "secret.key");

// server/src/runner.ts
var live = /* @__PURE__ */ new Map();
var liveByToken = (token) => [...live.values()].find((l) => l.token === token);

// server/src/bridge.ts
async function readJson(req, limit = 5e6) {
  let n = 0;
  const parts = [];
  for await (const c of req) {
    n += c.length;
    if (n > limit) throw new UserError("That is too large to send.");
    parts.push(c);
  }
  const s = Buffer.concat(parts).toString("utf8");
  return s ? JSON.parse(s) : {};
}
var inputs = /* @__PURE__ */ new Map();
var waiters = /* @__PURE__ */ new Map();
async function bridge(req, res) {
  const url = new URL(req.url, "http://x");
  if (!url.pathname.startsWith("/bridge/")) return false;
  const json = (code, body) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
    return true;
  };
  const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  const test = testTokens.get(token);
  const l = liveByToken(token);
  if (!test && !l) return json(401, { error: "This run has ended." });
  if (url.pathname === "/bridge/ask" && req.method === "POST") {
    const b = await readJson(req);
    if (test) {
      test.asked++;
      return json(200, { id: test.asked });
    }
    const { id } = run("INSERT INTO approvals (run_id, tool, input, created_at) VALUES (?, ?, ?, ?)", l.runId, b.tool_name, JSON.stringify(redactDeep(b.input ?? {})), now());
    inputs.set(id, b.input ?? {});
    addEvent(l.runId, l.taskId, { type: "approval", approvalId: id });
    changed(l.taskId);
    send("notify", { taskId: l.taskId, title: task(l.taskId)?.title, body: b.tool_name === "AskUserQuestion" ? "Has a question for you" : `Wants to use ${b.tool_name}` });
    return json(200, { id });
  }
  if (url.pathname === "/bridge/wait") {
    if (test) return json(200, { decision: { behavior: "allow" } });
    const id = Number(url.searchParams.get("id"));
    const a = approval(id);
    if (!a || a.runId !== l.runId) return json(404, { error: "No such request." });
    if (a.status === "pending") {
      await new Promise((resolve) => {
        const set = waiters.get(id) ?? /* @__PURE__ */ new Set();
        waiters.set(id, set);
        const done = () => {
          clearTimeout(t);
          set.delete(done);
          resolve();
        };
        const t = setTimeout(done, 25e3);
        set.add(done);
        res.on("close", done);
      });
    }
    const now2 = approval(id);
    if (now2.status === "pending") return json(200, { pending: true });
    const input = inputs.get(id);
    if (now2.status !== "allowed") return json(200, { decision: { behavior: "deny", message: now2.answer?.message || "The person running this said no. Try another way, or stop and explain why this is needed." } });
    const updatedInput = now2.tool === "AskUserQuestion" ? { questions: input?.questions ?? [], answers: now2.answer?.answers ?? {} } : input;
    return json(200, { decision: { behavior: "allow", updatedInput } });
  }
  return json(404, { error: "Not found" });
}

// server/src/doctor-cli.ts
boot();
var only = process.argv[2];
var srv = createServer((req, res) => {
  void bridge(req, res).then((h) => {
    if (!h) {
      res.writeHead(404);
      res.end();
    }
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
setBaseUrl(`http://127.0.0.1:${srv.address().port}`);
var mark = { ok: "  ok  ", fail: " FAIL ", skip: " skip ", running: "" };
var bad = 0;
for (const a of agents()) {
  if (only && a.id !== only) continue;
  console.log(`
${a.name}`);
  const d = await detect(a);
  if (!only && (!d.found || d.problem)) {
    console.log(`[ skip ] ${d.problem}`);
    continue;
  }
  const ok = await doctor(a, (s) => {
    if (s.state !== "running") console.log(`[${mark[s.state]}] ${s.label}${s.detail ? `: ${s.detail.split("\n")[0]}` : ""}`);
  });
  if (!ok) bad++;
}
srv.close();
process.exit(bad ? 1 : 0);
