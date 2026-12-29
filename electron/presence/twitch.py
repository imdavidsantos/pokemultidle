# Abre o miner da Twitch (pasta mods/, sem alterar nada nela) com o timer do temporizador.py.
# O cwd é a pasta da conta. Se o miner se reiniciar sozinho, ele passa por este arquivo de novo.
import sys

from temporizador import iniciar_temporizador

iniciar_temporizador()

from TwitchChannelPointsMiner.runner import cli  # noqa: E402

sys.exit(cli())
