import type { Browser, Page } from "@playwright/test";
import {
  chooseOption,
  createRoomAs,
  expect,
  expectNoAxeViolations,
  joinRoomAs,
  peekRoom,
  setTheme,
  shot,
  test,
  twoMembersInRoom,
  writeRoom,
} from "./support";

const card = (page: Page, name: string) =>
  page.getByRole("region", { name: "Pessoas na partida" }).locator(`li[data-player="${name}"]`);
const guessField = (page: Page) => page.getByLabel("$ whoami:");

async function startGame(owner: Page, { minutes = "3 min", rounds = "1" } = {}) {
  await chooseOption(owner, "Jogo da sala", "$sudo whoami");
  await chooseOption(owner, "Minutos por rodada", minutes);
  await chooseOption(owner, "Rodadas", rounds);
  await owner.getByRole("button", { name: "Iniciar partida" }).click();
  await expect(owner.getByRole("region", { name: "Escrita" })).toBeVisible();
}

async function write(page: Page, word: string) {
  await page.getByLabel(/Escreva/).fill(word);
  await page.getByRole("button", { name: "Enviar palavra" }).click();
}

async function guess(page: Page, text: string) {
  await guessField(page).fill(text);
  await guessField(page).press("Enter");
}

/** Ana has to find "Pelé" (by Bia); Bia has to find "Ada Lovelace" (by Ana). */
async function openRound(browser: Browser, options?: { minutes?: string; rounds?: string }) {
  const { ana, bia, code } = await twoMembersInRoom(browser);
  await startGame(ana, options);
  await write(ana, "Ada Lovelace");
  await expect(card(bia, "Ana").getByText("Escreveu")).toBeVisible();
  await write(bia, "Pelé");
  await expect(guessField(ana)).toBeVisible();
  await expect(guessField(bia)).toBeVisible();
  return { ana, bia, code };
}

test("a two-round game goes from writing to the podium and back to the lobby", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { ana, bia } = await openRound(browser, { rounds: "2" });
  await expect(card(ana, "Ana").getByText("???")).toBeVisible();
  await expect(card(ana, "Bia")).toContainText("Ada Lovelace");
  await expect(ana.getByText("Pelé")).toHaveCount(0);
  await expect(card(bia, "Ana")).toContainText("Pelé");
  await expect(card(bia, "Bia").getByText("???")).toBeVisible();

  await guess(ana, "pele");
  await expect(card(bia, "Ana").getByText(/Descobriu em/)).toBeVisible();
  await expect(guessField(ana)).toHaveCount(0);
  await guess(bia, "ada lovelace");
  await expect(ana.getByRole("region", { name: "Sua palavra" })).toContainText("Pelé");

  await expect(ana.getByText("Rodada 2 / 2")).toBeVisible({ timeout: 25_000 });
  await write(ana, "Darth Vader");
  await write(bia, "Saudade");
  await guess(ana, "saudade");
  await guess(bia, "darth vader");
  await expect(ana.getByRole("list", { name: "Pódio" })).toBeVisible({ timeout: 25_000 });
  await expect(ana.getByRole("region", { name: "Palavras da partida" })).toContainText("Saudade");
  await expect(bia.getByRole("button", { name: "Outra rodada" })).toHaveCount(0);
  await ana.getByRole("button", { name: "Outra rodada" }).click();
  await expect(bia.getByRole("heading", { name: "Lobby", exact: true })).toBeVisible();
});

test("the owner starts without who is missing, who then reads why there is no word", async ({
  browser,
}) => {
  const { ana, bia, code } = await twoMembersInRoom(browser);
  const { page: caio } = await joinRoomAs(browser, code, "Caio");
  await startGame(ana);
  const start = (page: Page) => page.getByRole("button", { name: "Começar sem quem falta" });
  await write(ana, "Ada Lovelace");
  await expect(card(ana, "Ana").getByText("Escreveu")).toBeVisible();
  await expect(start(ana)).toHaveCount(0);
  await write(bia, "Pelé");
  await expect(start(ana)).toBeVisible();
  await expect(start(bia)).toHaveCount(0);
  await start(ana).click();
  await expect(caio.getByText(/Você ficou sem palavra nesta rodada/)).toBeVisible();
  await expect(guessField(caio)).toHaveCount(0);
  const { page: late } = await joinRoomAs(browser, code, "Duda");
  await expect(late.getByText(/Você está assistindo/)).toBeVisible();
  await expect(guessField(late)).toHaveCount(0);
});

test("a wrong guess keeps the focus, shows the pause and never clears a draft", async ({
  browser,
}) => {
  const { ana, bia } = await openRound(browser);
  await guess(ana, "Maradona");
  await expect(ana.getByText("Palpite 1: “Maradona” não é.")).toBeVisible();
  await expect(ana.locator("[data-guess-pause]")).toBeVisible();
  await expect(guessField(ana)).toBeFocused();
  await guessField(ana).fill("Pel");
  await guess(bia, "Grace Hopper");
  await expect(card(ana, "Bia")).toContainText("Palpitou “Grace Hopper”");
  await expect(guessField(ana)).toHaveValue("Pel");
  await expect(ana.locator("[data-guess-pause]")).toHaveCount(0);
  await guess(ana, "Pelé");
  await expect(guessField(ana)).toHaveCount(0);
});

test("clock and guess field stay on screen while the round scrolls", async ({ browser }) => {
  const { ana } = await openRound(browser);
  for (const [width, height] of [
    [1440, 420],
    [390, 480],
  ]) {
    await ana.setViewportSize({ width, height });
    await ana.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    expect(await ana.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await expect(ana.getByRole("timer")).toBeInViewport({ ratio: 1 });
    await expect(guessField(ana)).toBeInViewport({ ratio: 1 });
    if (width === 390)
      await expect(ana.getByRole("tab", { name: "Jogo" })).toBeInViewport({ ratio: 0.95 });
  }
});

test("only the author accepts a guess, from the keyboard", async ({ browser }) => {
  const { ana, bia } = await openRound(browser);
  await guess(ana, "Edson Arantes");
  await expect(card(ana, "Ana")).toContainText("Edson Arantes");
  await expect(ana.getByRole("button", { name: /Aceitar/ })).toHaveCount(0);
  await expect(card(bia, "Ana").getByRole("button", { name: /palpites?/ })).toHaveCount(1);
  await expect(ana.locator("[data-guess-pause]")).toHaveCount(0);
  await guess(ana, "Garrincha");
  const toggle = card(bia, "Ana").getByRole("button", { name: /2 palpites/ });
  await toggle.focus();
  await bia.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await bia.getByRole("button", { name: /Aceitar o palpite “Edson Arantes”/ }).focus();
  await bia.keyboard.press("Enter");
  await expect(card(bia, "Ana").getByText(/Descobriu em/)).toBeVisible();
  // The button left the page with the solve: the focus waits on the person's card.
  await expect(card(bia, "Ana")).toBeFocused();
  await expect(guessField(ana)).toHaveCount(0);
});

test("a question is answered, changed and hinted without giving the word away", async ({
  browser,
}) => {
  const { ana, bia } = await openRound(browser);
  await ana.getByLabel("Pergunte ao time").fill("Sou brasileira?");
  await ana.keyboard.press("Enter");
  const pending = bia.getByRole("region", { name: "Esperando sua resposta" });
  await expect(pending).toContainText("Ana é Pelé");
  await expect(pending).toContainText("Sou brasileira?");
  await pending.getByRole("button", { name: "Sim" }).focus();
  await bia.keyboard.press("Enter");
  await expect(pending).toHaveCount(0);
  // The answered question moved to another list: the focus waits on the section, not on the body.
  await expect(bia.getByRole("heading", { name: "Perguntas", exact: true })).toBeFocused();
  const mine = ana.getByRole("region", { name: "Suas perguntas" });
  await expect(mine).toContainText("Sim: Bia");
  const answered = bia.getByRole("region", { name: "Já respondidas" });
  await answered.getByRole("button", { name: "Não", exact: true }).click();
  await expect(mine).toContainText("Não: Bia");
  await expect(mine).not.toContainText("Sim: Bia");

  await answered.getByRole("button", { name: "Dar uma dica" }).click();
  const tip = answered.getByLabel("Sua dica");
  await tip.fill("é o PELE!");
  await tip.press("Enter");
  await expect(answered.getByRole("alert")).toContainText("entrega a palavra");
  await expect(tip).toHaveValue("é o PELE!");
  await expect(tip).toBeFocused();
  await tip.fill("joga bola");
  await tip.press("Enter");
  await expect(mine).toContainText("joga bola");
  await expect(mine).not.toContainText("Não: Bia");
});

test("a reload in the middle of the round keeps words, guesses and clock", async ({ browser }) => {
  const { ana, code } = await openRound(browser);
  await guess(ana, "Maradona");
  await expect(card(ana, "Ana")).toContainText("Maradona");
  const { deadline } = (await peekRoom(code)).game.state;
  await ana.reload();
  await expect(card(ana, "Ana").getByText("???")).toBeVisible();
  await expect(card(ana, "Ana")).toContainText("Maradona");
  await expect(card(ana, "Bia")).toContainText("Ada Lovelace");
  expect((await peekRoom(code)).game.state.deadline).toBe(deadline);
});

for (const reducedMotion of ["no-preference", "reduce"] as const)
  test(`the revealed word types for at most 800 ms (${reducedMotion})`, async ({ browser }) => {
    const { ana, bia } = await openRound(browser);
    await ana.emulateMedia({ reducedMotion });
    await guess(ana, "Pelé");
    await guess(bia, "Ada Lovelace");
    const word = ana.getByRole("region", { name: "Sua palavra" }).locator("[data-typed-word]");
    await expect(word).toHaveText("Pelé");
    const endsAt = await word.evaluate((element) =>
      Math.max(
        ...[...element.children].map((letter) => {
          const style = getComputedStyle(letter);
          if (style.animationName === "none") return 0;
          return (
            (Number.parseFloat(style.animationDelay) + Number.parseFloat(style.animationDuration)) *
            1000
          );
        }),
      ),
    );
    if (reducedMotion === "reduce") expect(endsAt).toBe(0);
    else {
      expect(endsAt).toBeGreaterThan(0);
      expect(endsAt).toBeLessThanOrEqual(800);
    }
  });

for (const theme of ["dark", "light"] as const)
  test(`every phase passes axe and fits 390 and 1440 px (${theme})`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { ana, bia } = await twoMembersInRoom(browser);
    await ana.emulateMedia({ reducedMotion: "reduce" });
    await setTheme(ana, theme);
    await ana.reload();
    const check = async (phase: string) => {
      for (const width of [1440, 390]) {
        await ana.setViewportSize({ width, height: 900 });
        expect(
          await ana.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBe(0);
        await expectNoAxeViolations(ana);
        await shot(ana, `whoami-${phase}-${width}-${theme}`);
      }
      await ana.setViewportSize({ width: 1440, height: 900 });
    };
    await chooseOption(ana, "Jogo da sala", "$sudo whoami");
    await expect(ana.getByRole("listbox")).toHaveCount(0); // still fading out after the choice
    await check("lobby");
    await startGame(ana);
    await write(ana, "Ada Lovelace");
    await check("writing");
    await write(bia, "Pelé");
    await expect(guessField(ana)).toBeVisible();
    await guess(ana, "Maradona");
    await guess(bia, "Grace Hopper");
    await bia.getByLabel("Pergunte ao time").fill("Eu ainda estou viva?");
    await bia.keyboard.press("Enter");
    await ana.getByLabel("Pergunte ao time").fill("Sou brasileira?");
    await ana.keyboard.press("Enter");
    await bia.getByRole("button", { name: "Sim", exact: true }).click();
    await expect(ana.getByRole("region", { name: "Suas perguntas" })).toContainText("Sim: Bia");
    await ana.setViewportSize({ width: 390, height: 900 });
    const top = async (region: string) =>
      (await ana.getByRole("region", { name: region }).boundingBox())?.y ?? 0;
    expect(await top("Esperando sua resposta")).toBeLessThan(await top("Suas perguntas"));
    await check("guessing");
    await expect(ana.locator("[data-guess-pause]")).toHaveCount(0);
    await guess(ana, "Pelé");
    await expect(guessField(ana)).toHaveCount(0);
    await check("solved");
    await expect(bia.locator("[data-guess-pause]")).toHaveCount(0);
    await guess(bia, "Ada Lovelace");
    await expect(ana.getByRole("region", { name: "Sua palavra" })).toBeVisible();
    await check("reveal");
    await expect(ana.getByRole("list", { name: "Pódio" })).toBeVisible({ timeout: 25_000 });
    await expect(ana.locator("body > canvas")).toHaveCount(0);
    await check("podium");
  });

test("a full room with the longest names and words fits 390 px", async ({ page }) => {
  test.setTimeout(60_000);
  const code = await createRoomAs(page, "Ana");
  const room = await peekRoom(code);
  const ana = room.members[0];
  const name = (i: number) => `Pessoa${String(i).padStart(2, "0")}`.padEnd(20, "M");
  const others = Array.from({ length: 11 }, (_, i) => ({ ...ana, id: `p${i}`, name: name(i) }));
  room.members = [ana, ...others];
  const ids: string[] = room.members.map((member: { id: string }) => member.id);
  const now = Date.now();
  room.game = {
    type: "whoami",
    playerIds: ids,
    state: {
      config: { minutes: 7, rounds: 1 },
      players: ids.map((id) => ({ id, online: true })),
      phase: "guessing",
      round: 1,
      words: {},
      draw: ids.map((id, i) => ({
        playerId: id,
        word: `${i}`.padEnd(40, "W"),
        authorId: ids[(i + 1) % ids.length],
      })),
      startedAt: now,
      solved: {},
      guesses: ids.map((id, i) => ({
        id: `g${i}`,
        playerId: id,
        text: "X".repeat(40),
        atMs: 1000,
      })),
      questions: ids.map((id, i) => ({
        id: `q${i}`,
        askerId: id,
        text: "Q".repeat(120),
        atMs: 1000,
        answers: [],
      })),
      guessPause: {},
      askPause: {},
      results: [],
      deadline: now + 420_000,
      winners: [],
      endReason: null,
    },
  };
  await writeRoom(code, room);
  await page.reload();
  await expect(page.locator("li[data-player]")).toHaveCount(12);
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    const cut = [...document.querySelectorAll('[aria-label="$sudo whoami"] *')]
      .filter((element) => element.getBoundingClientRect().right > root.clientWidth + 1)
      .map((element) => element.outerHTML.slice(0, 120));
    return { page: root.scrollWidth - root.clientWidth, cut };
  });
  expect(overflow).toEqual({ page: 0, cut: [] });
  await shot(page, "whoami-full-390");

  // Moving back up with the keyboard never leaves the focus under the fixed clock and guess field.
  const accept = page.getByRole("button", { name: /^Aceitar/ });
  await accept.evaluate((button) => {
    const bar = document.querySelector('[data-slot="whoami-bar"]') as HTMLElement;
    button.scrollIntoView({ block: "center" });
    window.scrollBy(0, button.getBoundingClientRect().top - bar.getBoundingClientRect().top - 8);
  });
  await accept.focus();
  const bar = await page.locator('[data-slot="whoami-bar"]').boundingBox();
  const focused = await accept.boundingBox();
  expect(focused?.y).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0));
});

test("spotlight: one turn at a time, ended by a solve and then a give-up or a skip", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { ana, bia, code } = await twoMembersInRoom(browser);
  await chooseOption(ana, "Jogo da sala", "$sudo whoami");
  await chooseOption(ana, "Modo", "Jogador da rodada");
  await chooseOption(ana, "Minutos por vez", "2 min");
  await chooseOption(ana, "Rodadas", "1");
  await expect(ana.getByText(/Até 4 min de partida/)).toBeVisible();
  await expect(bia.getByText("Jogador da rodada", { exact: true })).toBeVisible();
  await ana.getByRole("button", { name: "Iniciar partida" }).click();
  await write(ana, "Ada Lovelace");
  await write(bia, "Pelé");

  await expect
    .poll(async () => (await peekRoom(code)).game.state.focus, { timeout: 10_000 })
    .toBeTruthy();
  const state = (await peekRoom(code)).game.state;
  const anaId = state.players[0].id;
  const [first, second] = state.turns[0] === anaId ? [ana, bia] : [bia, ana];
  const [firstName, secondName] = first === ana ? ["Ana", "Bia"] : ["Bia", "Ana"];

  await expect(first.getByText("Sua vez. Pergunte e dê palpites.")).toBeVisible();
  await expect(second.getByText(`Vez de ${firstName}. Responda às perguntas.`)).toBeVisible();
  await expect(guessField(second)).toHaveCount(0);
  await expect(second.getByLabel("Pergunte ao time")).toHaveCount(0);
  await expectNoAxeViolations(first);
  await expectNoAxeViolations(second);

  await guess(first, first === ana ? "pele" : "ada lovelace");
  await expect(second.locator("[data-slot=whoami-bar]")).toContainText(`${firstName} era`);
  await expect(second.getByText(/Próxima vez em/)).toBeVisible();

  await expect(second.getByText("Sua vez. Pergunte e dê palpites.")).toBeVisible({
    timeout: 15_000,
  });
  if (second === ana) {
    await ana.getByRole("button", { name: "Desistir" }).click();
    await ana.getByRole("alertdialog").getByRole("button", { name: "Desistir" }).click();
  } else {
    await ana.getByRole("button", { name: "Pular vez" }).click();
    await ana.getByRole("alertdialog").getByRole("button", { name: "Pular vez" }).click();
  }
  await expect(ana.getByRole("list", { name: "Pódio" })).toBeVisible({ timeout: 25_000 });
  await expect(ana.getByRole("heading", { name: `${firstName} venceu!` })).toBeVisible();
  await expect(ana.getByRole("heading", { name: `${secondName} venceu!` })).toHaveCount(0);
});
