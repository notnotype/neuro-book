import resource, subprocess, sys, time
t = time.time()
p = subprocess.run(sys.argv[2:], cwd=sys.argv[1], capture_output=True, text=True)
w = time.time() - t
r = resource.getrusage(resource.RUSAGE_CHILDREN)
print(f"exit={p.returncode} wall={w:.1f}s cpu={r.ru_utime + r.ru_stime:.1f}s maxrss={r.ru_maxrss/1024/1024:.2f}GB lines={len((p.stdout+p.stderr).splitlines())}")
open(__import__('os').environ.get('MEAS_OUT', '/dev/null'), 'w').write(p.stdout + p.stderr)
