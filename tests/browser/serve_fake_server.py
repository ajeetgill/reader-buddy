# The real Reader Buddy server, but with stand-in voice models (no downloads).
import asyncio, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'server', 'fakes'))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'backend'))
import server_streaming as srv
srv.LAST_ENGINE_FILE = os.path.join(tempfile.mkdtemp(), '.last_engine')
asyncio.run(srv.main())
