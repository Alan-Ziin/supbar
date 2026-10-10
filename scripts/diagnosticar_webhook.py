"""Teste controlado de HMAC: não cria pagamentos nem modifica pedidos."""
import getpass
import hashlib
import hmac
import json
import time
import urllib.error
import urllib.request
import uuid

URL = 'https://supbar.onrender.com/webhooks/mercadopago'


def montar_requisicao(segredo):
    request_id = str(uuid.uuid4())
    data_id = 'DIAGNOSTICO'
    ts = str(int(time.time()))
    manifesto = f'id:{data_id};request-id:{request_id};ts:{ts};'
    assinatura = hmac.new(segredo.encode(), manifesto.encode(), hashlib.sha256).hexdigest()
    # Evento desconhecido: após autenticar, a rota o ignora sem consultar o gateway.
    corpo = json.dumps({'type': 'diagnostic', 'data': {'id': data_id}}).encode()
    request = urllib.request.Request(URL + '?data.id=' + data_id, data=corpo, headers={
        'Content-Type': 'application/json',
        'x-request-id': request_id,
        'x-signature': f'ts={ts},v1={assinatura}',
    })
    return request_id, request


def main():
    segredo = getpass.getpass('Cole a assinatura secreta do painel Mercado Pago (entrada oculta): ')
    if not segredo or segredo != segredo.strip():
        print('Chave vazia ou com espaços nas extremidades. Copie novamente.')
        return 1
    request_id, request = montar_requisicao(segredo)
    print('ID enviado:', request_id)
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.load(response)
            if response.status == 200 and result == {'received': True, 'ignored': True}:
                print('HTTP 200: assinatura aceita; nenhum pedido foi alterado.')
                return 0
            print('Resposta inesperada. Confirme o deploy e a URL da API.')
    except urllib.error.HTTPError as error:
        print('HTTP', error.code)
        if error.code == 401:
            print('Compare o ID enviado com x-request-id nos logs do Render.')
            print('IDs iguais: conferir chave carregada no backend. IDs diferentes: investigar proxy.')
        elif error.code == 503:
            print('Confirme MP_WEBHOOK_SECRET no backend e o último deploy.')
    except (urllib.error.URLError, TimeoutError, ValueError):
        print('Falha de conexão ou resposta inválida. Confira se o serviço está Live.')
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
