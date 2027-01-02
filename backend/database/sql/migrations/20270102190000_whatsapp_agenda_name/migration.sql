-- O nome da conversa veio da agenda do celular: o do perfil, que chega em cada mensagem do cliente, não o troca.
ALTER TABLE "WhatsAppConversation" ADD COLUMN IF NOT EXISTS "nameFromAgenda" BOOLEAN NOT NULL DEFAULT false;
