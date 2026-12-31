# Sourced by both wrappers before Bun can load checkout configuration.
set -ef
root=$(pwd -P)
# Include enclosing checkouts even when a nested .git marker is invalid.
ancestor=$root
while [ "$ancestor" != / ]; do
  if [ -e "$ancestor/.git" ]; then root=$ancestor; fi
  ancestor=$(command -p dirname "$ancestor")
done

saved_ifs=$IFS
IFS=:
for dir in $PATH; do
  case "$dir" in /*) ;; *) continue ;; esac
  [ -f "$dir/bun" ] && [ -x "$dir/bun" ] || continue
  base=$(command -p realpath "$dir") || continue
  target=$(command -p realpath "$base/bun") || continue
  case "$base/" in "$root/"*) continue ;; esac
  case "$target" in "$root/"*) continue ;; esac
  IFS=$saved_ifs
  # Preserve the executable name for multicall launchers.
  exec "$base/bun" --config="$script_dir/bunfig.toml" --no-env-file "$script_dir/${0##*/}.bun.ts" "$@"
done
echo "Bun is required on PATH outside the reviewed checkout." >&2
exit 127
