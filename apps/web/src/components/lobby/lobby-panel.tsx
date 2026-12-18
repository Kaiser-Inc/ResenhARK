"use client";

import { GameConfigForm } from "@/components/lobby/game-config-form";
import { HitlineLobby } from "@/components/lobby/hitline-lobby";
import { HowToPlay } from "@/components/lobby/how-to-play";
import { HuehintConfigForm } from "@/components/lobby/huehint-config-form";
import { TaleclueConfigForm } from "@/components/lobby/taleclue-config-form";
import { WhoamiConfigForm } from "@/components/lobby/whoami-config-form";
import { RoomHeader } from "@/components/room/room-header";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type Send, gameErrorMessage } from "@/lib/game-errors";
import { type RoomView, WHOAMI_MAX_PLAYERS, WHOAMI_MIN_PLAYERS } from "@resenhark/shared";
import { useState } from "react";
import { toast } from "sonner";

const GAMES = [
  { value: "hitline", label: "Hitline" },
  { value: "huehint", label: "Huehint" },
  { value: "taleclue", label: "Taleclue" },
  { value: "whoami", label: "$sudo whoami" },
];
const MIN_PLAYERS = { hitline: 1, huehint: 1, taleclue: 3, whoami: WHOAMI_MIN_PLAYERS };

export function LobbyPanel({
  room,
  send,
  connected,
}: { room: RoomView; send: Send; connected: boolean }) {
  const [starting, setStarting] = useState(false);
  const isOwner = room.ownerId === room.you;
  const owner = room.members.find((m) => m.id === room.ownerId);
  const { lobby } = room;
  const taleclue = lobby.selectedGame === "taleclue";
  const whoami = lobby.selectedGame === "whoami";
  const hitline = lobby.selectedGame === "hitline";
  const running = room.game !== null && room.game.view.phase !== "game-over";
  const disabled = !connected || running;
  const online = room.members.filter((member) => member.online).length;
  const enoughPlayers = online >= MIN_PLAYERS[lobby.selectedGame];
  async function act(event: string, payload?: unknown) {
    const ack = await send(event, payload);
    if (!ack.ok) toast.error(gameErrorMessage(ack.error, lobby.selectedGame));
    return ack;
  }
  async function configure(event: string, payload?: unknown) {
    return act(event, payload);
  }
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <RoomHeader>
        <PageHeader
          title="Lobby"
          description={
            hitline
              ? "Escolha o jogo, monte a pilha de músicas e chame o time."
              : taleclue
                ? "Uma pista, várias cartas. Encontre a carta do narrador."
                : whoami
                  ? "Todo mundo sabe quem você é, menos você."
                  : "Uma cor, uma dica. Chame o time ou treine de memória sozinho."
          }
        />
      </RoomHeader>
      <section aria-label="Lobby" className="flex max-w-[960px] flex-col gap-8">
        {isOwner ? (
          <Field className="max-w-sm">
            <FieldLabel htmlFor="selected-game">Jogo da sala</FieldLabel>
            <Select
              items={GAMES}
              value={lobby.selectedGame}
              disabled={disabled}
              onValueChange={(game) => {
                if (game) void configure("lobby:select-game", { game });
              }}
            >
              <SelectTrigger id="selected-game" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GAMES.map((game) => (
                  <SelectItem key={game.value} value={game.value}>
                    {game.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <p className="font-medium">
            Jogo escolhido: {GAMES.find((game) => game.value === lobby.selectedGame)?.label}
          </p>
        )}
        <div className="flex max-w-[960px] flex-col gap-6">
          {!isOwner ? (
            <p className="text-base font-medium">Aguardando {owner?.name ?? "o dono"} iniciar</p>
          ) : null}
          {hitline ? (
            <>
              <HitlineLobby
                lobby={lobby}
                isOwner={isOwner}
                disabled={disabled}
                online={online}
                onAction={configure}
              />
              <GameConfigForm
                config={lobby.config}
                disabled={disabled}
                onChange={
                  isOwner ? (config) => void configure("lobby:configure", config) : undefined
                }
              />
            </>
          ) : taleclue ? (
            <TaleclueConfigForm
              config={lobby.taleclueConfig}
              disabled={disabled}
              onChange={
                isOwner ? (config) => void configure("lobby:configure-taleclue", config) : undefined
              }
            />
          ) : whoami ? (
            <>
              <WhoamiConfigForm
                config={lobby.whoamiConfig}
                players={online}
                disabled={disabled}
                onChange={
                  isOwner ? (config) => void configure("lobby:configure-whoami", config) : undefined
                }
              />
              <p className="text-sm text-muted-foreground">
                Melhor em call, sem compartilhar a tela.
                {online > WHOAMI_MAX_PLAYERS
                  ? ` Jogam ${WHOAMI_MAX_PLAYERS} pessoas; as outras assistem.`
                  : ""}
              </p>
            </>
          ) : (
            <>
              <HuehintConfigForm
                config={lobby.huehintConfig}
                disabled={disabled}
                onChange={
                  isOwner
                    ? (config) => void configure("lobby:configure-huehint", config)
                    : undefined
                }
              />
              <p className="text-sm text-muted-foreground">
                Com uma pessoa online: treino solo de 5 rodadas. A cor aparece por 5 segundos.
              </p>
            </>
          )}
          <HowToPlay
            key={lobby.selectedGame}
            setup={
              hitline
                ? { type: "hitline", config: lobby.config }
                : taleclue
                  ? { type: "taleclue", config: lobby.taleclueConfig }
                  : whoami
                    ? { type: "whoami", config: lobby.whoamiConfig }
                    : { type: "huehint", config: lobby.huehintConfig }
            }
          />
          {isOwner ? (
            <div className="flex flex-col items-start gap-2">
              <Button
                type="button"
                loading={starting}
                disabled={disabled || starting || !enoughPlayers}
                aria-describedby={!enoughPlayers ? "player-minimum" : undefined}
                onClick={async () => {
                  setStarting(true);
                  try {
                    await act("game:start");
                  } finally {
                    setStarting(false);
                  }
                }}
              >
                Iniciar partida
              </Button>
              {!enoughPlayers ? (
                <p id="player-minimum" className="text-sm text-muted-foreground">
                  {gameErrorMessage("not-enough-players", lobby.selectedGame)}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
