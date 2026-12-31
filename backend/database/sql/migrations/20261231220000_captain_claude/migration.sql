-- Assinatura do Claude de cada escritório (`claude setup-token`, conectada pelo administrador do escritório): o token
-- cifrado, o final que a tela mostra, quando foi conectado e quando a Anthropic o recusou.
ALTER TABLE "CaptainAccount" ADD COLUMN "claudeTokenEnc" TEXT,
    ADD COLUMN "claudeTokenLast4" TEXT,
    ADD COLUMN "claudeConnectedAt" TIMESTAMP(3),
    ADD COLUMN "claudeRefusedAt" TIMESTAMP(3);
