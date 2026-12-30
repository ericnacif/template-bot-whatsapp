# Poeira e Punhal

Jogo de ação 3D original para navegador, ambientado no cangaço. Inácia atravessa a caatinga ao entardecer para devolver ao povo os poços tomados pelo Coronel.

**Para jogar:** abra `poeira-e-punhal.html` no Chrome ou no Edge. É um arquivo só e funciona sem internet (só as fontes do título vêm da web).

| Ação | PlayStation | Xbox | Teclado e mouse |
| --- | --- | --- | --- |
| Mover, correr | Analógico esq., L3 | Analógico esq., LS | WASD, Shift |
| Câmera, travar alvo | Analógico dir., R3 | Analógico dir., RS | Mouse, Tab |
| Golpe | □ | X | Clique |
| Golpe pesado (quebra a guarda) | △ | Y | F |
| Defesa; aparo no brilho azul | L1 | LB | Botão direito |
| Esquiva; duas vezes, rolar | ○ | B | Espaço |
| Rajada (gasta coragem) | R1 | RB | Q |
| Cantil, assobio | Direcional ↓, ↑ | Direcional ↓, ↑ | R, T |

## Código

| Arquivo | O que faz |
| --- | --- |
| `src/world.js` | Relevo, céu, água, vegetação, arraiais e capim |
| `src/body.js` | Corpos, roupas e armas esculpidos por campos de distância |
| `src/anim.js` | Passada com pés plantados, cinemática inversa, golpes e queda física |
| `src/cloth.js` | Manta, lenço e cabelo simulados |
| `src/fx.js`, `src/post.js`, `src/audio.js` | Partículas, pós-processamento e som sintetizado |
| `src/main.js`, `src/input.js` | Combate, jagunços, câmera, menus e comandos |

Para gerar o arquivo de novo: `npm install` e `npm run build`.

Personagens, mundo, arte, animações e trilha são originais e gerados por código. Única biblioteca: [three.js](https://threejs.org) (MIT).
