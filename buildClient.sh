#!/bin/sh

# ============================================================================
# Archaeopteryx pin
#
# To bump the bundled archaeopteryx version, edit ARCHAEOPTERYX_SHA below to
# the desired commit from https://github.com/cmzmasek/archaeopteryx-js and
# commit this file. The next build will:
#   1. Check out that SHA inside the archaeopteryx-js submodule
#   2. Regenerate public/js/bundle/bundle2.js from it
# ============================================================================
ARCHAEOPTERYX_SHA="50f091d68971337c5ccc72000fcb740911e02819"

# ============================================================================
# Options
#
#   --skip-auspice   do not rebuild the Nextstrain (Auspice) viewer. It is slow
#                    and independent of the Dojo build: its only inputs are
#                    public/js/auspice-custom/ (index.html, extend/) and the
#                    installed auspice package, its output is the gitignored
#                    public/js/auspice-custom/dist/, and only the
#                    /nextstrain-viewer route uses it. Skip it when you have
#                    not touched any of those. (Same as SKIP_AUSPICE=1.)
# ============================================================================
usage() {
    cat <<'USAGE'
Usage: ./buildClient.sh [--skip-auspice]

  --skip-auspice   Skip the slow Auspice (Nextstrain viewer) build. Safe when you have
                   not changed public/js/auspice-custom/ or the auspice package; the
                   existing public/js/auspice-custom/dist/ is left as it is.
                   Environment equivalent: SKIP_AUSPICE=1
  -h, --help       Show this help.
USAGE
}

[ "$SKIP_AUSPICE" = "0" ] && SKIP_AUSPICE=""
for arg in "$@"; do
    case "$arg" in
        --skip-auspice) SKIP_AUSPICE=1 ;;
        -h|--help) usage; exit 0 ;;
        *) echo "buildClient.sh: unknown option: $arg" >&2; usage >&2; exit 2 ;;
    esac
done

maxParam=""
if [ -f /proc/cpuinfo ] ; then
    cpus=`grep -c "^processor[[:space:]]*:" /proc/cpuinfo`
    if [ $cpus -gt 10 ] ; then
	maxParam="maxOptimizationProcesses=10"
    fi
fi

echo "Using maxParam: $maxParam"

# Ensure the archaeopteryx-js submodule directory exists (no-op on subsequent builds)
git submodule update --init public/js/archaeopteryx/archaeopteryx-js || exit 1

# Sync archaeopteryx-js to ARCHAEOPTERYX_SHA only if it's not already there
ARCHY_DIR=public/js/archaeopteryx/archaeopteryx-js
CURRENT_SHA=$(cd "$ARCHY_DIR" && git rev-parse HEAD)
if [ "$CURRENT_SHA" != "$ARCHAEOPTERYX_SHA" ]; then
    echo "Archaeopteryx at $CURRENT_SHA; checking out pinned $ARCHAEOPTERYX_SHA..."
    (cd "$ARCHY_DIR" && git fetch origin && git checkout "$ARCHAEOPTERYX_SHA") || exit 1
else
    echo "Archaeopteryx already at pinned SHA $ARCHAEOPTERYX_SHA"
fi

# The bundler skips regeneration when its script and input contents match.
sh public/js/bundle/make_bundle2.sh --if-needed || exit 1

cd public/js/
./util/buildscripts/build.sh --profile ./release.profile.js --release  $maxParam

echo "Finished Dojo build"

# Build a custom Auspice frontend bundle (here: public/js)
AUSPICE_OUT=auspice-custom/dist/index.html
if [ -n "$SKIP_AUSPICE" ]; then
    echo "Skipping the Auspice frontend build (--skip-auspice)."
    if [ ! -f "$AUSPICE_OUT" ]; then
        echo "WARNING: there is no earlier Auspice build ($AUSPICE_OUT)." >&2
        echo "         /nextstrain-viewer will show its 'not built' page until you run: npm run build:nextstrain" >&2
    else
        # inputs that change the output: the custom files and the installed auspice package
        STALE=`find auspice-custom/index.html auspice-custom/extend ../../node_modules/auspice/package.json -newer "$AUSPICE_OUT" -print 2>/dev/null | head -n 1`
        if [ -n "$STALE" ]; then
            echo "WARNING: $STALE is newer than the last Auspice build; the viewer may be out of date." >&2
            echo "         Run ./buildClient.sh without --skip-auspice (or npm run build:nextstrain) to rebuild it." >&2
        fi
    fi
else
    cd auspice-custom || exit 1
    echo "Building Auspice frontend..."
    npx auspice build --extend ./extend/config.json
    cd .. || exit 1
fi

cd ../.. || exit 1
echo "Done"
