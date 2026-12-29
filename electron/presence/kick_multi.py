# Roda TODAS as contas da Kick em um único processo Python (menos RAM que um processo por conta).
# Cada conta tem a própria thread e o próprio loop asyncio: uma requisição lenta de uma não trava as outras.
# O app reescreve o config.json quando uma conta é ligada/desligada; este arquivo aplica a diferença
# sem reiniciar as demais. Cada linha de log sai marcada com "@@conta@@ " para o app saber de quem é.
import asyncio
import json
import os
import sys
import threading
import time

from loguru import logger

from localization import load_language
from account_manager import AccountManager
from temporizador import iniciar_temporizador

rodando = {}  # alias -> {"cfg", "thread", "loop", "task", "parando"}


def _formato(registro):
    marca = "@@{extra[conta]}@@ " if registro["extra"].get("conta") else ""
    return marca + "{time:HH:mm:ss} | {level: <8} | {message}\n{exception}"


def _thread_conta(alias, config, info):
    async def principal():
        info["loop"] = asyncio.get_running_loop()
        info["task"] = asyncio.current_task()
        if info["parando"]:
            return
        gerente = AccountManager(config)
        await gerente.start_all()

    # contextualize vale para tudo que nasce desta thread (tarefas e to_thread inclusive)
    with logger.contextualize(conta=alias):
        codigo = 0
        try:
            asyncio.run(principal())
        except asyncio.CancelledError:
            pass
        except BaseException as e:
            codigo = 1
            logger.error(f"Conta parou com erro: {e}")
        if not info["parando"]:
            logger.info(f"#FIM# {codigo}")


def _ligar(alias, conta, base):
    info = {"cfg": conta, "loop": None, "task": None, "parando": False}
    config = dict(base, Accounts=[conta])
    info["thread"] = threading.Thread(target=_thread_conta, args=(alias, config, info), daemon=True)
    rodando[alias] = info
    info["thread"].start()


def _desligar(info):
    info["parando"] = True
    loop, task = info["loop"], info["task"]
    if loop and task and info["thread"].is_alive():
        try:
            loop.call_soon_threadsafe(task.cancel)
        except RuntimeError:
            pass  # o loop acabou de fechar


def _ler_config():
    with open("config.json", "r", encoding="utf-8") as f:
        return json.load(f)


def main():
    logger.remove()
    logger.add(sys.stderr, level="INFO", format=_formato, colorize=False)
    load_language("pt")

    def apagar_tokens():
        for nome in ("config.json", "miner.json"):
            try:
                os.remove(nome)
            except OSError:
                pass

    iniciar_temporizador(apagar_tokens)

    while True:
        try:
            config = _ler_config()
        except FileNotFoundError:
            break  # o app apagou o config (fechou ou parou tudo)
        except (OSError, ValueError):
            time.sleep(1)  # arquivo sendo trocado: tenta de novo
            continue

        desejadas = {c["alias"]: c for c in config.get("Accounts", [])}

        for alias, info in list(rodando.items()):
            if desejadas.get(alias) != info["cfg"]:
                _desligar(info)
                if not info["thread"].is_alive():
                    del rodando[alias]

        for alias, conta in desejadas.items():
            if alias not in rodando:
                _ligar(alias, conta, config)
                time.sleep(2)  # não entra com todas as contas no mesmo segundo

        time.sleep(1)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
