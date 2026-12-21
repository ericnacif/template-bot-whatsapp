#!/bin/sh
# Terminal simulator: talk to the bot with no WhatsApp account. Extra arguments go to it,
# e.g. `simulate --flow=examples/pousada-ia/flow.json`.
exec node /app/dist/scripts/simulate.js "$@"
