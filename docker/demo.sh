#!/bin/sh
# The guesthouse demo: `docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo`.
exec node /app/dist/scripts/simulate.js --flow=examples/pousada/flow.json "$@"
