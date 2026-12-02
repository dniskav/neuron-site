import { dict } from './core';

const es = {
  title: 'Neuron: redes neuronales en TypeScript',
  description: 'Neuron es una librería minimalista de redes neuronales en TypeScript puro, sin dependencias y con gradientes escritos a mano.',
  home: 'Neuron, inicio',
  guideLabel: 'Mostrar la guía de esta pantalla',
  guideTitle: 'Guía de esta pantalla',
  menu: 'Principal',
  dots: 'Pantallas',
  language: 'Idioma',
  screens: { inicio: 'Inicio', neurona: 'Neurona', ensenale: 'Enséñale', equipo: 'Equipo', paleta: 'Paleta', laberinto: 'Laberinto', atajo: 'Atajo', snake: 'Snake', juegos: 'Juegos', historia: 'Historia' },
};
export type LayoutText = typeof es;

const en: LayoutText = {
  title: 'Neuron: neural networks in TypeScript',
  description: 'Neuron is a minimal neural network library in pure TypeScript, with zero dependencies and hand-written gradients.',
  home: 'Neuron, home',
  guideLabel: 'Show the guide for this screen',
  guideTitle: 'Guide for this screen',
  menu: 'Main',
  dots: 'Screens',
  language: 'Language',
  screens: { inicio: 'Home', neurona: 'Neuron', ensenale: 'Teach it', equipo: 'Team', paleta: 'Paddle', laberinto: 'Maze', atajo: 'Shortcut', snake: 'Snake', juegos: 'Games', historia: 'History' },
};

const pt: LayoutText = {
  title: 'Neuron: redes neurais em TypeScript',
  description: 'Neuron é uma biblioteca minimalista de redes neurais em TypeScript puro, sem dependências e com gradientes escritos à mão.',
  home: 'Neuron, início',
  guideLabel: 'Mostrar o guia desta tela',
  guideTitle: 'Guia desta tela',
  menu: 'Principal',
  dots: 'Telas',
  language: 'Idioma',
  screens: { inicio: 'Início', neurona: 'Neurônio', ensenale: 'Ensine', equipo: 'Equipe', paleta: 'Raquete', laberinto: 'Labirinto', atajo: 'Atalho', snake: 'Snake', juegos: 'Jogos', historia: 'História' },
};

const fr: LayoutText = {
  title: 'Neuron : des réseaux de neurones en TypeScript',
  description: 'Neuron est une bibliothèque minimaliste de réseaux de neurones en TypeScript pur, sans dépendances et avec des gradients écrits à la main.',
  home: 'Neuron, accueil',
  guideLabel: 'Afficher le guide de cet écran',
  guideTitle: 'Guide de cet écran',
  menu: 'Principal',
  dots: 'Écrans',
  language: 'Langue',
  screens: { inicio: 'Accueil', neurona: 'Neurone', ensenale: 'Apprends-lui', equipo: 'Équipe', paleta: 'Raquette', laberinto: 'Labyrinthe', atajo: 'Raccourci', snake: 'Snake', juegos: 'Jeux', historia: 'Histoire' },
};

export const layoutText = dict({ es, en, pt, fr });
