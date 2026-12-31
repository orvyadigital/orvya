<?php

// Variáveis de ambiente do Orvya. Mesmos nomes da aplicação original, para facilitar a transição de configuração.

// Liga/desliga lido do ambiente; ausente ou em branco (o docker-compose repassa vazio) vale o padrão.
$flag = static function (string $key, bool $default): bool {
    $value = env($key);

    return $value === null || $value === '' ? $default : filter_var($value, FILTER_VALIDATE_BOOL);
};
$production = env('APP_ENV', 'local') === 'production';

return [
    'node_env' => env('APP_ENV', 'local') === 'production' ? 'production' : (env('APP_ENV') === 'testing' ? 'test' : 'development'),
    'app_url' => rtrim((string) env('APP_URL', 'http://localhost:8088'), '/'),
    'app_version' => env('APP_VERSION', '2.0.0'),
    'git_sha' => env('GIT_SHA', 'dev'),
    // Pasta compartilhada com os agentes do servidor (troca de versão, nome do host e DNS). No Docker, ./storage/host-bridge.
    'host_bridge_dir' => env('HOST_BRIDGE_DIR') ?: null,
    'commercial_timezone' => env('COMMERCIAL_TIMEZONE') ?: 'America/Sao_Paulo',

    'database_control_dir' => env('DATABASE_CONTROL_DIR'),
    'session_secret' => env('SESSION_SECRET', ''),
    'encryption_key' => env('ENCRYPTION_KEY', ''),
    'encryption_key_previous' => env('ENCRYPTION_KEY_PREVIOUS') ?: null,
    'install_token' => env('INSTALL_TOKEN') ?: null,

    's3' => [
        'endpoint' => env('S3_ENDPOINT', 'http://minio:9000'),
        'region' => env('S3_REGION', 'us-east-1'),
        'bucket' => env('S3_BUCKET', 'orvya-files'),
        'key' => env('S3_ACCESS_KEY', 'orvya'),
        'secret' => env('S3_SECRET_KEY', ''),
    ],

    'smtp' => [
        'host' => env('SMTP_HOST') ?: null,
        'port' => env('SMTP_PORT') ? (int) env('SMTP_PORT') : null,
        'user' => env('SMTP_USER') ?: null,
        'pass' => env('SMTP_PASS') ?: null,
        'from' => env('SMTP_FROM', 'Orvya <nao-responda@orvya.local>'),
    ],

    'asaas' => [
        'api_url' => env('ASAAS_API_URL', 'https://api-sandbox.asaas.com/v3'),
        'api_key' => env('ASAAS_API_KEY') ?: null,
        'simulation_enabled' => filter_var(env('ASAAS_SIMULATION_ENABLED', false), FILTER_VALIDATE_BOOL),
        'webhook_token' => env('ASAAS_WEBHOOK_TOKEN') ?: null,
    ],

    // ODSign (assinatura eletrônica): "Conectar com ODSign" pelo OAuth 2.0 com PKCE. O app_url é também o `iss` que
    // o ODSign devolve na autorização. Credenciais do aplicativo Orvya no ODSign (`php artisan oauth:client` de lá): a
    // variável vence o que está salvo em Super Admin › Integrações › ODSign.
    'odsign' => [
        'api_url' => rtrim((string) (env('ODSIGN_API_URL') ?: 'https://app.odsign.com.br/api/v1'), '/'),
        'app_url' => rtrim((string) (env('ODSIGN_APP_URL') ?: 'https://app.odsign.com.br'), '/'),
        'authorize_path' => '/oauth/authorize',
        'token_path' => '/oauth/token',
        'revoke_path' => '/oauth/revoke',
        'provision_path' => '/oauth/provision',
        'oauth' => [
            'client_id' => env('ODSIGN_OAUTH_CLIENT_ID') ?: null,
            'client_secret' => env('ODSIGN_OAUTH_CLIENT_SECRET') ?: null,
            'events_secret' => env('ODSIGN_EVENTS_SECRET') ?: null,
        ],
    ],

    // Fábrica de Cálculos (TRF3): motor dos cálculos previdenciários (RGPS Benefícios e Atrasados) pela API pública,
    // com a chave `x-api-key` concedida pela plataforma. A variável vence o que está salvo em Super Admin › Integrações
    // › Fábrica de Cálculos; o endereço só muda para apontar para outro ambiente da Fábrica.
    'fabrica_calculos' => [
        'url' => rtrim((string) (env('FABRICA_CALCULOS_URL') ?: 'https://fabrica-de-calculos.app.trf3.jus.br'), '/'),
        'api_key' => env('FABRICA_CALCULOS_API_KEY') ?: null,
    ],

    'google' => [
        'client_id' => env('GOOGLE_CLIENT_ID') ?: null,
        'client_secret' => env('GOOGLE_CLIENT_SECRET') ?: null,
        // Cliente OAuth do tipo iOS (bundle net.orvya.ios): o app fala direto com o Google, com PKCE e sem segredo, e o
        // servidor só confere o ID token emitido para este cliente. O client ID não é segredo.
        'ios_client_id' => env('GOOGLE_IOS_CLIENT_ID') ?: '486408974684-e9sipr5kgctj1hc1anlbdkvmkf139m5s.apps.googleusercontent.com',
    ],

    // Entrar e cadastrar com a Microsoft, e o OneDrive: aplicativo no Microsoft Entra. As variáveis vencem o salvo em Super Admin ›
    // Integrações › Login com Microsoft.
    'microsoft' => [
        'client_id' => env('MICROSOFT_CLIENT_ID') ?: null,
        'client_secret' => env('MICROSOFT_CLIENT_SECRET') ?: null,
    ],

    // Google Drive de cada pessoa do escritório: aplicativo no Google Cloud (cliente OAuth, chave do seletor e número do
    // projeto). As variáveis vencem o salvo em Super Admin › Integrações › Google Drive; os endereços só mudam no ambiente
    // de teste, para o simulador.
    'google_drive' => [
        'client_id' => env('GOOGLE_DRIVE_CLIENT_ID') ?: null,
        'client_secret' => env('GOOGLE_DRIVE_CLIENT_SECRET') ?: null,
        'api_key' => env('GOOGLE_DRIVE_API_KEY') ?: null,
        'project_number' => env('GOOGLE_DRIVE_PROJECT_NUMBER') ?: null,
        'auth_url' => env('GOOGLE_DRIVE_AUTH_URL') ?: 'https://accounts.google.com/o/oauth2/v2/auth',
        'token_url' => env('GOOGLE_DRIVE_TOKEN_URL') ?: 'https://oauth2.googleapis.com/token',
        'revoke_url' => env('GOOGLE_DRIVE_REVOKE_URL') ?: 'https://oauth2.googleapis.com/revoke',
        'api_url' => env('GOOGLE_DRIVE_API_URL') ?: 'https://www.googleapis.com',
        'picker_url' => env('GOOGLE_DRIVE_PICKER_URL') ?: 'https://apis.google.com/js/api.js',
    ],

    // OneDrive de cada pessoa: usa o aplicativo do login com a Microsoft, acima. Os endereços só mudam no ambiente de teste, para
    // o simulador.
    'onedrive' => [
        'auth_url' => env('ONEDRIVE_AUTH_URL') ?: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        'token_url' => env('ONEDRIVE_TOKEN_URL') ?: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        'api_url' => env('ONEDRIVE_API_URL') ?: 'https://graph.microsoft.com/v1.0',
    ],

    // Dropbox e Box de cada pessoa: um aplicativo em cada serviço. As variáveis vencem o salvo em Super Admin › Integrações; os
    // endereços só mudam no ambiente de teste, para o simulador.
    'dropbox' => [
        'client_id' => env('DROPBOX_CLIENT_ID') ?: null,
        'client_secret' => env('DROPBOX_CLIENT_SECRET') ?: null,
        'auth_url' => env('DROPBOX_AUTH_URL') ?: 'https://www.dropbox.com/oauth2/authorize',
        'token_url' => env('DROPBOX_TOKEN_URL') ?: 'https://api.dropboxapi.com/oauth2/token',
        'api_url' => env('DROPBOX_API_URL') ?: 'https://api.dropboxapi.com',
        'content_url' => env('DROPBOX_CONTENT_URL') ?: 'https://content.dropboxapi.com',
    ],
    'box' => [
        'client_id' => env('BOX_CLIENT_ID') ?: null,
        'client_secret' => env('BOX_CLIENT_SECRET') ?: null,
        'auth_url' => env('BOX_AUTH_URL') ?: 'https://account.box.com/api/oauth2/authorize',
        'token_url' => env('BOX_TOKEN_URL') ?: 'https://api.box.com/oauth2/token',
        'revoke_url' => env('BOX_REVOKE_URL') ?: 'https://api.box.com/oauth2/revoke',
        'api_url' => env('BOX_API_URL') ?: 'https://api.box.com',
        'upload_url' => env('BOX_UPLOAD_URL') ?: 'https://upload.box.com/api/2.0',
    ],

    // ChatGPT de cada pessoa ("Entrar com o ChatGPT", com o uso do plano dela). As variáveis vencem o salvo em Super Admin ›
    // Integrações › ChatGPT; os endereços só mudam no ambiente de teste, para o simulador.
    'chatgpt' => [
        'client_id' => env('CHATGPT_CLIENT_ID') ?: null,
        'client_secret' => env('CHATGPT_CLIENT_SECRET') ?: null,
        'issuer' => env('CHATGPT_ISSUER') ?: 'https://auth.openai.com',
        'auth_url' => env('CHATGPT_AUTH_URL') ?: 'https://auth.openai.com/api/accounts/authorize',
        'token_url' => env('CHATGPT_TOKEN_URL') ?: 'https://auth.openai.com/api/accounts/oauth/token',
        'revoke_url' => env('CHATGPT_REVOKE_URL') ?: 'https://auth.openai.com/api/accounts/oauth/revoke',
        'resource' => env('CHATGPT_RESOURCE') ?: 'https://api.openai.com/v1',
        'api_url' => env('CHATGPT_API_URL') ?: 'https://api.openai.com/v1',
    ],

    // Iniciar sessão com a Apple (app do iPhone, bundle net.orvya.ios). A chave do Sign in with Apple (Keys › Sign in with
    // Apple, App ID primário net.orvya.ios) assina o client secret usado para obter e revogar o refresh token da Apple, como
    // exige a App Store na desconexão e na exclusão da conta. Sem a chave, o login funciona e a revogação fica desligada.
    'apple' => [
        'client_id' => env('APPLE_SIGNIN_CLIENT_ID') ?: 'net.orvya.ios',
        'team_id' => env('APPLE_SIGNIN_TEAM_ID') ?: 'X23B5MZ5FB',
        'key_id' => env('APPLE_SIGNIN_KEY_ID') ?: null,
        'key_p8' => env('APPLE_SIGNIN_KEY_P8') ?: null,
        // Aplicativo web: Services ID agrupado ao App ID primário net.orvya.ios (o `sub` do usuário é o mesmo do iPhone),
        // com o domínio do app e o Return URL `<APP_URL>/login`. Em branco, o botão da Apple não aparece no web.
        'web_client_id' => env('APPLE_SIGNIN_WEB_CLIENT_ID') ?: null,
    ],

    // Notificações push do app do iPhone (APNs, autenticação por token). `key_p8`: conteúdo do .p8 (PEM) ou o mesmo em
    // base64. Sem `key_id` ou `key_p8`, o envio fica desligado (App\Modules\Alerts\ApnsClient::configured).
    'fcm' => ['project' => env('FCM_PROJECT_ID'), 'email' => env('FCM_CLIENT_EMAIL'), 'private_key' => env('FCM_PRIVATE_KEY')],
    'apns' => [
        'key_id' => env('APNS_KEY_ID') ?: null,
        'team_id' => env('APNS_TEAM_ID') ?: 'X23B5MZ5FB',
        'topic' => env('APNS_TOPIC') ?: 'net.orvya.ios',
        'key_p8' => env('APNS_KEY_P8') ?: null,
    ],

    // Serviço especializado em Node: documentos, PDFs e conectores judiciais.
    'engine' => [
        'url' => rtrim((string) env('ENGINE_URL', 'http://engine:3300'), '/'),
        'token' => env('ENGINE_TOKEN', ''),
    ],

    // Números de WhatsApp conectados por QR Code (serviço waha): sem a chave, esse modo não existe. `app_url` é o endereço do
    // nginx que o serviço usa para entregar os eventos.
    'waha' => [
        'url' => rtrim((string) env('WAHA_URL', 'http://waha:3000'), '/'),
        'key' => (string) env('WAHA_API_KEY', ''),
        'app_url' => rtrim((string) env('WAHA_APP_INTERNAL_URL', 'http://nginx'), '/'),
    ],

    // Confirmação de humano do Cloudflare (Turnstile) no cadastro: sem as duas chaves, fica desligada.
    'turnstile' => [
        'site_key' => (string) env('TURNSTILE_SITE_KEY', ''),
        'secret' => (string) env('TURNSTILE_SECRET_KEY', ''),
    ],

    // Editor de .docx no visualizador (ONLYOFFICE, serviço onlyoffice): sem o segredo, a edição fica desligada.
    // `app_url` é o endereço do nginx que o ONLYOFFICE usa para baixar o arquivo e devolver a edição.
    'doc_editor' => [
        'secret' => (string) env('ONLYOFFICE_JWT_SECRET', ''),
        'internal_url' => rtrim((string) env('ONLYOFFICE_INTERNAL_URL', 'http://onlyoffice'), '/'),
        'app_url' => rtrim((string) env('ONLYOFFICE_APP_INTERNAL_URL', 'http://nginx'), '/'),
    ],

    // Serviço de tempo real (services/realtime): token das rotas internas de autorização do stream.
    'realtime_token' => (string) env('REALTIME_TOKEN', ''),

    'rate_limit_exempt_ips' => array_values(array_filter(array_map('trim', explode(',', (string) env('RATE_LIMIT_EXEMPT_IPS', '127.0.0.1,::1'))))),
    'audit_log_purge_enabled' => $flag('AUDIT_LOG_PURGE_ENABLED', false),
    // Dados de demonstração (DemoSeeder/DevelopmentSeeder): só com DEMO_SEED ligado e nunca em produção. Sem
    // DEMO_PASSWORD, a senha das contas fictícias é aleatória e aparece uma vez no log do serviço setup; o Super Admin
    // fictício só é criado com APP_URL em localhost (servidor público passa pelo /install).
    'demo_seed' => $flag('DEMO_SEED', false),
    'demo_password' => env('DEMO_PASSWORD') ?: null,
    'dev_data_profile' => env('DEV_DATA_PROFILE') ?: 'rich',

    // Git pelo painel (módulo Repository): ferramenta de desenvolvimento. Desligado, as rotas do GitHub nem são
    // registradas. GIT_PANEL_ENABLED; o nome antigo (REVIEWS_ENABLED) continua valendo para não mudar os .env existentes.
    'git_panel_enabled' => $flag('GIT_PANEL_ENABLED', $flag('REVIEWS_ENABLED', ! $production)),
    // Área Operação do Super Admin (versões, servidor, funcionalidades, buscas judiciais, índices): exige a
    // lista de IPs do painel (Configurações › Segurança) preenchida. Ligada por padrão em produção.
    'operations_require_ip_allowlist' => $flag('OPERATIONS_REQUIRE_IP_ALLOWLIST', $production),
    // Orvya IA: uma só chave de API do Claude para toda a plataforma, usada quando ela não foi salva em
    // Super Admin › Orvya IA › Configurações, mais o serviço local de embeddings da base de conhecimento.
    'captain' => [
        // Chave de API do Claude usada quando ela não foi salva em Super Admin › Orvya IA › Configurações.
        'anthropic_key' => env('ANTHROPIC_API_KEY') ?: null,

        // Claude Code CLI usado pela conexão por assinatura (o escritório escolhido ou todos, em Super Admin › Orvya IA).
        'claude_bin' => (string) env('CLAUDE_CODE_BIN', 'claude'),

        // Embeddings da base de conhecimento, no serviço `embeddings` do compose (docker-compose.yml).
        'embeddings' => [
            'url' => (string) env('EMBEDDINGS_URL', 'http://embeddings:3500'),
            // Dimensão do modelo: muda junto com a coluna `vector` das tabelas, então não é configurável por .env.
            'dimensions' => 384,
            // O e5 espera os prefixos "passage: " no que é indexado e "query: " no que é perguntado.
            'passage_prefix' => 'passage: ',
            'query_prefix' => 'query: ',
            // O modelo corta em 512 tokens; o lote é o que o TEI aceita por requisição.
            'batch' => 32,
            'timeout' => (int) env('EMBEDDINGS_TIMEOUT', 60),
        ],
    ],
];
