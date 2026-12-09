import sys

from smartbus_bigdata.cli import main

# Pipe output is not always UTF-8 on Windows; ETA tables contain Vietnamese station names.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

main()
