// The mod's only program-launching boundary. Keep JSON as one literal
// argument; no shell is involved when invoking the helper.
import { exec, home, window } from "herdr";

// Upstream's checksum-verified provisioning, retained for Unix machines.
const PROVISION = String.raw`
v=$1
dest="$HOME/.local/share/herdr-linear/app/$v"
bin="$dest/herdr-linear"
[ -x "$bin" ] && { printf '%s' "$bin"; exit 0; }
case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) echo "no herdr-linear for $(uname -s)" >&2; exit 1 ;; esac
case "$(uname -m)" in x86_64|amd64) arch=amd64 ;; arm64|aarch64) arch=arm64 ;; *) echo "no herdr-linear for $(uname -m)" >&2; exit 1 ;; esac
name="herdr-linear_$v""_$os""_$arch.tar.gz"
url="https://github.com/mrolafsson/herdr-linear/releases/download/v$v"
tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "$url/$name" -o "$tmp/$name" && curl -fsSL "$url/checksums.txt" -o "$tmp/sums" || { echo "couldn't download herdr-linear $v" >&2; exit 1; }
want=$(grep " $name\$" "$tmp/sums" | cut -d' ' -f1)
if command -v sha256sum >/dev/null 2>&1; then have=$(sha256sum "$tmp/$name" | cut -d' ' -f1); else have=$(shasum -a 256 "$tmp/$name" | cut -d' ' -f1); fi
[ -n "$want" ] && [ "$want" = "$have" ] || { echo "herdr-linear $v didn't match its checksum" >&2; exit 1; }
tar -xzf "$tmp/$name" -C "$tmp" herdr-linear || exit 1
mkdir -p "$dest" && mv "$tmp/herdr-linear" "$bin.new" && chmod 755 "$bin.new" && mv "$bin.new" "$bin" || exit 1
printf '%s' "$bin"
`;

const binaries = new Map();
export function binary(version, machine) {
  if (!machine && window().platform === "windows") {
    // No upstream Windows release yet: build.ps1 -InstallHelper installs
    // this native local port separately from downloaded upstream releases.
    const root = home().replace(/\\/g, "/").replace(/\/$/, "");
    return Promise.resolve(`${root}/.local/share/herdr-linear/app/${version}-windows-local/herdr-linear.exe`);
  }
  const k = version + "\0" + (machine ?? "");
  if (!binaries.has(k)) {
    const p = exec("sh", ["-c", PROVISION, "sh", version], { on: machine }).then((r) => {
      if (r.code !== 0 || !r.stdout.trim()) throw new Error(r.stderr.trim().split("\n").pop() || `herdr-linear: exit ${r.code}`);
      return r.stdout.trim();
    });
    p.catch(() => binaries.delete(k));
    binaries.set(k, p);
  }
  return binaries.get(k);
}

export class AppError extends Error {
  constructor(res) {
    super(res.error);
    this.signedOut = Boolean(res.signedOut);
    this.noRepo = Boolean(res.noRepo);
  }
}

export async function job(version, req, machine, cx, limitMs = 5 * 60000) {
  const { job: id } = await ask(version, { ...req, bg: true }, machine);
  const until = Date.now() + limitMs;
  while (Date.now() < until) {
    await new Promise((resolve) => cx.timer.after(1000, resolve));
    const res = await ask(version, { op: "job", job: id }, machine);
    if (res.done) {
      if (res.result?.error) throw new AppError(res.result);
      return res.result;
    }
  }
  throw new Error("It is taking too long; the job continues in the background. Retry to find the existing branch/PR.");
}

export async function ask(version, req, machine) {
  const bin = await binary(version, machine);
  const r = await exec(bin, ["app", JSON.stringify(req)], { on: machine });
  let res;
  try {
    res = JSON.parse(r.stdout);
  } catch {
    throw new Error(r.stderr.trim().split("\n").pop() || `herdr-linear: exit ${r.code}`);
  }
  if (res?.error) throw new AppError(res);
  return res;
}
