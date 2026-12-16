# Auditoria do laboratório de confiabilidade

A versão pública de partida era a compilação `c7b403a0961a`. O redesenho editorial de novembro estava na branch `design/academic-report`, com controles móveis em duas linhas, fontes locais, explicação combinatória e tabela acessível por teclado. A implementação parte dessa branch.

## Interface de partida

- O painel publicado tinha coluna fixa de 320 px no desktop. Rótulo, range com tamanho intrínseco e percentual disputavam essa largura. As fórmulas em linha única exigiam rolagem dentro do painel.
- A confiabilidade aparecia depois de várias formas simultâneas de H. O gráfico principal comparava tamanhos de treino, sem mostrar o efeito de mover o controle de disponibilidade dentro de um cenário.
- O laboratório anterior já oferecia a regra lógica junto da confiabilidade e exemplos de falha. A referência editorial oferecia tipografia, quebras e controles móveis mais legíveis. Essas decisões orientaram o novo painel.
- Capturas da versão de partida: [desktop](../academic-report/desktop-opening-before.png) e [celular](../academic-report/phone-controls-before.png).

## Implementação

- O laboratório abre em modo univariado a 80%, com 512 observações de treino por classe e limite inclusivo de perda média de 10%. As duas modalidades compartilham o cenário. Na primeira visita, os controles individuais herdam o valor comum. Nas visitas seguintes, restauram o último vetor individual da sessão. O botão de aplicar o valor comum permite sincronização explícita, e o reset restaura somente as disponibilidades do modo ativo.
- O gráfico principal mostra R(p) ou a confiabilidade avaliada ao longo da trajetória que parte do vetor de disponibilidades nulas, passa pelo vetor definido pelos controles e chega ao vetor de disponibilidades de 100%. Cada trecho interpola linearmente as cinco disponibilidades. O ponto central mostra a confiabilidade da configuração atual. As expressões, o diagrama e os impactos usam os mesmos estados canônicos. A análise por amostra, o platô, a tabela de 40 casos, o diagrama combinatório e a metodologia continuam disponíveis abaixo do laboratório.
- A expressão lógica é comparada com os 32 estados canônicos antes de desenhar as portas. Se a família não puder ser representada pela árvore monotônica, a interface mostra a disjunção exata de estados com as negações necessárias. Os impactos preservam o sinal.
- O motor Python, as perdas, os hashes e os arquivos de exportação mantêm a metodologia existente. Um estado de sucesso contém pelo menos um preditor treinado para um subconjunto cuja perda média atende ao corte. Isso define uma família crescente de estados de disponibilidade, mesmo se as perdas dos preditores individuais forem não monotônicas. A avaliação no navegador usa produtos de probabilidades de presença e ausência, inclusive nos extremos.

## Validação científica

O build reproduziu os 40 casos a partir dos CSVs com hashes verificados. Os 133 testes do repositório passaram. A verificação independente do JavaScript usou os 32 vértices de cada cenário, o cálculo univariado em 101 disponibilidades inteiras, cortes para os cinco sensores, e uma família não monotônica de teste. O cenário de aula produziu 23 de 32 estados de sucesso e coeficientes `[0,1,7,9,5,1]`. As confiabilidades para a configuração de referência, para as falhas de S1, S2 e S4 separadamente, e para a falha conjunta de S2 e S4 foram, respectivamente, 95,872%, 95,360%, 79,360%, 80,000% e 0,000%.
