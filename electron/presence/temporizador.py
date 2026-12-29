# Timer dentro do próprio miner: o app (ou o modo Node) renova o arquivo de prazo a cada 2 s.
# Se o prazo vencer sem renovação, o miner se encerra sozinho.
import json
import os
import threading
import time


def iniciar_temporizador(ao_sair=None):
    arq_prazo = os.environ.get("PM_PRAZO")
    aviso = os.environ.get("PM_AVISO")
    arq_pid = os.path.abspath("vivo.pid")
    if not arq_prazo:
        return

    def rodar():
        ate, troca = time.time() + 15, False
        anterior = time.time()
        while True:
            agora = time.time()
            try:
                with open(arq_pid) as f:
                    meu = f.read() == str(os.getpid())
            except OSError:
                meu = False
            try:
                if meu:
                    os.utime(arq_pid)
                else:
                    with open(arq_pid, "w") as f:
                        f.write(str(os.getpid()))
            except OSError:
                pass
            try:
                with open(arq_prazo, encoding="utf-8") as f:
                    dados = json.load(f)
                ate, troca = dados["ate"] / 1000, dados["troca"]
            except (OSError, ValueError, KeyError):
                pass  # arquivo sendo trocado: fica com o último valor lido
            if agora - anterior > 8:  # o PC dormiu: dá tempo do app voltar a renovar
                ate = max(ate, agora + 15)
                time.sleep(10)
            elif agora > ate:
                if troca:
                    try:
                        with open(aviso, "w", encoding="utf-8") as f:
                            json.dump({"em": int(agora * 1000), "visto": {}}, f)
                    except OSError:
                        pass
                if ao_sair:
                    ao_sair()
                os._exit(3)
            anterior = agora
            time.sleep(1)

    threading.Thread(target=rodar, daemon=True).start()
