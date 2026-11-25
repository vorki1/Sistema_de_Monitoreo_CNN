import os, pathlib, subprocess, tempfile, time, uuid, sys, socket, ssl as tls, http.client
openssl = os.environ.get("CNN_OPENSSL", "openssl")
uid = "cnn-audit-" + uuid.uuid4().hex[:8]
mock, front = uid + "-api", uid + "-front"
host = "monitor.cmp.test"
image = sys.argv[1] if len(sys.argv) > 1 else "cnn-security-audit:local"

def run(*args, **kw):
    return subprocess.check_output(args, text=True, **kw).strip()

with tempfile.TemporaryDirectory() as folder:
    p = pathlib.Path(folder)
    def ssl(*args):
        return run(openssl, *args, cwd=folder, stderr=subprocess.DEVNULL)
    p.joinpath("index").touch()
    p.joinpath("serial").write_text("1000\n")
    p.joinpath("ca.cnf").write_text("""
[ca]
default_ca=local
[local]
database=index
serial=serial
new_certs_dir=.
certificate=client-ca.pem
private_key=ca.key
default_md=sha256
default_days=1
default_crl_days=1
policy=policy
[policy]
commonName=supplied
[server]
subjectAltName=DNS:monitor.cmp.test
extendedKeyUsage=serverAuth
[client]
extendedKeyUsage=clientAuth
""")
    ssl("req","-x509","-newkey","rsa:2048","-nodes","-days","2","-subj","/CN=Audit CA","-addext","keyUsage=critical,keyCertSign,cRLSign","-keyout","ca.key","-out","client-ca.pem")
    for name, ext in [("server","server"), ("operator","client"), ("revoked","client")]:
        ssl("req","-newkey","rsa:2048","-nodes","-subj","/CN="+name,"-keyout",name+"-key.pem","-out",name+".csr")
        ssl("ca","-batch","-notext","-config","ca.cnf","-extensions",ext,"-in",name+".csr","-out",name+"-chain.pem")
    ssl("ca","-config","ca.cnf","-revoke","revoked-chain.pem")
    ssl("ca","-config","ca.cnf","-gencrl","-out","client-crl.pem")
    ssl("req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=Unknown CA","-keyout","unknown-key.pem","-out","unknown-chain.pem")
    # La API simulada solo sirve datos sintéticos.
    mockjs = """
const http = require('node:http');
http.createServer((req,res) => {
  res.setHeader('Content-Type','application/json');
  const pathname = new URL(req.url,'http://fixture').pathname;
  const data = {
    '/instrumento/areas': {areas:['3100','"><img src=x onerror="window.auditInjected=1">']},
    '/instrumento/analisis-matriz-a': {},
    '/alertas/datos_alertas': {estadisticas:{},alertas:[]},
    '/instrumento/123': {informacion_general:[{Identificador:123,Nombre_TAG:'TAG-DE-PRUEBA'}]},
    '/instrumento/123/historico': [{x:'2026-11-10T08:00:00Z',y:10},{x:'2026-11-10T08:01:00Z',y:20}],
    '/alertas/tabla-alertas-instrumentos': [],
    '/alertas/instrumento/123/historial': {identificador:123,estado:'cerradas',total:0,page:1,limit:50,total_pages:0,data:[]},
    '/asistente/general': {respuesta:'Texto sintético',alertas:[]}
  };
  if (pathname.includes('onerror') && pathname.endsWith('/subareas')) return res.end(JSON.stringify({subareas:[]}));
  res.end(JSON.stringify(data[pathname] ?? {upstream:req.url, forwarded:req.headers['x-forwarded-for'] ?? null, method:req.method}));
}).listen(8000,'0.0.0.0');
"""
    run("docker","network","create",uid)
    try:
        run("docker","run","-d","--name",mock,"--network",uid,"--network-alias","fastapi-capstone","node:24-alpine","node","-e",mockjs)
        run("docker","run","-d","--name",front,"--network",uid,"--read-only","--tmpfs","/tmp","--tmpfs","/etc/nginx/conf.d:uid=101,gid=101,mode=0750","--cap-drop","ALL","--security-opt","no-new-privileges:true","-p","127.0.0.1::8443","-e","CMP_HOST="+host,
            "-e","NGINX_ENVSUBST_FILTER=^CMP_HOST$", "--mount",f"type=bind,src={folder},dst=/tls,readonly",image)
        port = run("docker","port",front,"8443/tcp").split(":")[-1]
        def request(path, client="operator", method="GET", origin=None, body=None, other_host=None, extra=()):
            name = other_host or host
            ctx = tls.create_default_context(cafile=str(p/"client-ca.pem"))
            if client:
                ctx.load_cert_chain(p/(client+"-chain.pem"), p/(client+"-key.pem"))
            connection = http.client.HTTPSConnection(name, int(port), context=ctx, timeout=4)
            headers = {"Host": name}
            if origin:
                headers["Origin"] = origin
            if body is not None:
                headers["Content-Type"] = "application/json"
            if extra:
                key, val = extra[1].split(": ",1)
                headers[key] = val
            try:
                connection.sock = ctx.wrap_socket(socket.create_connection(("127.0.0.1",int(port)),timeout=4), server_hostname=name)
                connection.request(method,path,body=body,headers=headers)
                response = connection.getresponse()
                return response.status, str(response.headers)+response.read().decode(errors="replace")
            except (OSError, http.client.HTTPException):
                return 0, ""
            finally:
                connection.close()

        for _ in range(5):
            if request("/")[0] == 200:
                break
            time.sleep(.5)
        run("docker","exec",front,"nginx","-t")
        results = []
        def check(label, expected, path, **kw):
            code, response = request(path, **kw)
            assert code in expected, (label,code,response[:400])
            results.append(label)
            return response
        home = check("certificado válido", [200], "/")
        for header in ("content-security-policy", "strict-transport-security", "x-frame-options: deny",
                       "x-content-type-options: nosniff", "cache-control: no-store", "referrer-policy: no-referrer"):
            assert header in home.lower(), header
        results.append("seis cabeceras de protección")
        check("sin certificado /", [0,400,403], "/", client=None)
        check("sin certificado /api", [0,400,403], "/api/instrumento/areas", client=None)
        check("certificado de CA ajena", [0,400,403], "/api/instrumento/areas", client="unknown")
        check("certificado revocado", [0,400,403], "/", client="revoked")
        check("host alternativo", [0,400,403,421], "/", other_host="invalid.cmp.test")
        check("catálogo autorizado", [200], "/api/instrumento/areas")
        check("ECharts local", [200], "/vendor/echarts.min.js")
        for path in ("/data/instrumentos_1.json","/.git/config","/.env","/README.md","/tests/api.test.cjs","/docs","/api/docs",
                     "/api/openapi.json","/api/admin/exportar-excel","/api/instrumento/datos","/api/matriz/conexion-metris",
                     "/api/instrumento/areas/../../docs","/api/instrumento/areas/%2e%2e/%2e%2e/docs",
                     "/api/instrumento/areas/%252e%252e%252f%252e%252e%252fdocs/subareas"):
            if path.endswith("subareas"):
                check(path, [200,404], path)
                status, response = request(path)
                if status == 200:
                    assert '"/instrumento/areas/%252e' in response, response
            else:
                check(path, [404], path)
        check("GET iniciado en otro sitio", [403], "/api/instrumento/areas",extra=("-H","Sec-Fetch-Site: cross-site"))
        check("POST al catálogo", [405], "/api/instrumento/areas", method="POST")
        check("GET al asistente", [405], "/api/asistente/general")
        check("preflight no permitido", [405], "/api/asistente/general", method="OPTIONS", origin="https://evil.test")
        check("POST origen ajeno", [403], "/api/asistente/general", method="POST", origin="https://evil.test", body="{}")
        check("POST sin Origin", [403], "/api/asistente/general", method="POST", body="{}")
        check("cuerpo mayor de 4 KiB", [413], "/api/asistente/general", method="POST", origin="https://"+host, body="x"*4200)
        res = check("POST mismo origen", [200], "/api/asistente/general", method="POST", origin="https://"+host, body="{}")
        assert "access-control-allow-origin" not in res.lower()
        res = check("codificación de subárea preservada", [200], "/api/instrumento/areas/Estaci%C3%B3n%20de%20bombeo/subareas")
        assert '/instrumento/areas/Estaci' in res and '%20de%20bombeo' in res, res
        res = check("cabecera reenviada de cliente eliminada", [200], "/api/alertas/tipos",extra=("-H","X-Forwarded-For: 192.0.2.1"))
        assert '"forwarded":null' in res, res
        rate = [request("/api/instrumento/123/historico?minutos=60")[0] for _ in range(8)]
        assert 200 in rate and 429 in rate, rate
        results.append("limitación de consultas costosas")
        print(f"{len(results)} verificaciones:", *results, sep="\n")
    finally:
        if sys.exc_info()[0]:
            subprocess.run(["docker", "logs", front], check=False)
        subprocess.run(["docker","rm","-f",front,mock],capture_output=True)
        subprocess.run(["docker","network","rm",uid],capture_output=True)
