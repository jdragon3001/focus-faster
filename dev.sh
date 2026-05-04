#!/bin/bash
trap 'kill 0' EXIT
(cd server && npm run dev) &
(cd web && npm run dev) &
wait
