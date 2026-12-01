/** Portada, Neurona, Juegos e Historia: pantallas sin lógica propia. */
import { dict } from './core';

const es = {
  hero: {
    sub: 'Redes neuronales que puedes ver aprender. Hechas a mano, sin cajas negras.',
    deps: '· 0 dependencias',
    scrollLabel: 'Desliza hacia abajo',
    scroll: 'desliza',
  },
  neurona: {
    canvas: 'Dibujo animado de una neurona: señales llegan por las dendritas, el cuerpo se ilumina y dispara un pulso por el axón.',
    hint: 'Toca una rama para enviarle una señal',
    eyebrow: 'La pieza más pequeña',
    title: 'Así piensa una neurona',
    steps: [
      { h: 'Escucha', p: 'Recibe señales. Unas pesan más que otras.' },
      { h: 'Decide', p: 'Si juntan lo suficiente, se enciende.' },
      { h: 'Avisa', p: 'Pasa el mensaje a las siguientes.' },
    ],
    closingHtml: 'Neuron empieza aquí: <b>una sola neurona</b>. Con muchas, una serpiente aprende a jugar.',
  },
  juegos: { title: 'Juegos', sub: 'Pequeños juegos donde la red es la protagonista.', tag: 'en construcción' },
  historia: { title: 'Historia', sub: 'De una sola neurona a las redes que hoy conversan.', tag: 'en construcción' },
};
export type LessonsText = typeof es;

const en: LessonsText = {
  hero: {
    sub: 'Neural networks you can watch as they learn. Built by hand, no black boxes.',
    deps: '· 0 dependencies',
    scrollLabel: 'Scroll down',
    scroll: 'scroll',
  },
  neurona: {
    canvas: 'Animated drawing of a neuron: signals arrive through the dendrites, the body lights up and fires a pulse down the axon.',
    hint: 'Tap a branch to send it a signal',
    eyebrow: 'The smallest piece',
    title: 'How a neuron thinks',
    steps: [
      { h: 'It listens', p: 'It gets signals. Some count more than others.' },
      { h: 'It decides', p: 'If together they are enough, it lights up.' },
      { h: 'It tells', p: 'It passes the message on to the next ones.' },
    ],
    closingHtml: 'Neuron starts here: <b>one single neuron</b>. With lots of them, a snake learns to play.',
  },
  juegos: { title: 'Games', sub: 'Little games where the network is the star.', tag: 'under construction' },
  historia: { title: 'History', sub: 'From one single neuron to the networks that chat with us today.', tag: 'under construction' },
};

const pt: LessonsText = {
  hero: {
    sub: 'Redes neurais que você pode ver aprendendo. Feitas à mão, sem caixas-pretas.',
    deps: '· 0 dependências',
    scrollLabel: 'Role para baixo',
    scroll: 'role',
  },
  neurona: {
    canvas: 'Desenho animado de um neurônio: sinais chegam pelos dendritos, o corpo se ilumina e dispara um pulso pelo axônio.',
    hint: 'Toque em um ramo para mandar um sinal',
    eyebrow: 'A menor peça',
    title: 'Assim pensa um neurônio',
    steps: [
      { h: 'Escuta', p: 'Recebe sinais. Uns pesam mais que outros.' },
      { h: 'Decide', p: 'Se juntos forem suficientes, ele acende.' },
      { h: 'Avisa', p: 'Passa a mensagem para os próximos.' },
    ],
    closingHtml: 'Neuron começa aqui: <b>um único neurônio</b>. Com muitos, uma cobra aprende a jogar.',
  },
  juegos: { title: 'Jogos', sub: 'Pequenos jogos em que a rede é a protagonista.', tag: 'em construção' },
  historia: { title: 'História', sub: 'De um único neurônio às redes que hoje conversam.', tag: 'em construção' },
};

const fr: LessonsText = {
  hero: {
    sub: 'Des réseaux de neurones que tu peux regarder apprendre. Faits à la main, sans boîtes noires.',
    deps: '· 0 dépendances',
    scrollLabel: 'Fais défiler vers le bas',
    scroll: 'défile',
  },
  neurona: {
    canvas: 'Dessin animé d’un neurone : des signaux arrivent par les dendrites, le corps s’illumine et envoie une impulsion dans l’axone.',
    hint: 'Touche une branche pour lui envoyer un signal',
    eyebrow: 'La plus petite pièce',
    title: 'Comment pense un neurone',
    steps: [
      { h: 'Il écoute', p: 'Il reçoit des signaux. Certains pèsent plus que d’autres.' },
      { h: 'Il décide', p: 'Si ensemble ils suffisent, il s’allume.' },
      { h: 'Il prévient', p: 'Il passe le message aux suivants.' },
    ],
    closingHtml: 'Neuron commence ici : <b>un seul neurone</b>. Avec beaucoup, un serpent apprend à jouer.',
  },
  juegos: { title: 'Jeux', sub: 'De petits jeux où le réseau est la vedette.', tag: 'en construction' },
  historia: { title: 'Histoire', sub: 'D’un seul neurone aux réseaux qui discutent aujourd’hui.', tag: 'en construction' },
};

export const lessonsText = dict({ es, en, pt, fr });
