<?php

// WhatsApp dos escritórios. O endereço da API da Meta só muda no ambiente de teste, para o simulador.
return [
    'graph_url' => rtrim((string) env('WHATSAPP_GRAPH_URL'), '/') ?: 'https://graph.facebook.com',
];
