#!/bin/sh
curl -s -X POST http://localhost:5173/api/mail/spike -H 'content-type: application/json' -H 'origin: http://localhost:5173' -d "$1"; echo
