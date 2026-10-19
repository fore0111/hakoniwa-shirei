(() => {
'use strict';
const W = 640, H = 360;
const cv = document.getElementById('game');
const g = cv.getContext('2d');
g.imageSmoothingEnabled = false;
const FONT = "'DotGothic16', 'MS Gothic', 'Osaka-Mono', monospace";

const C = {
  desk: '#10131c', desk2: '#151a27', bar: '#07090e',
  panel: '#0c1210', panelEdge: '#4a3a22',
  road: '#33270f', roadLine: '#c08a30', block: '#101c16', house: '#2a4234', win: '#ffb347',
  paper: '#e6dcc0', paperLine: '#d2c6a4', ink: '#2b261e', inkDim: '#7a705a',
  red: '#cc3b2e', green: '#7cc072', amber: '#e8a843', text: '#d9d2bd', dim: '#858b99',
  btn: '#39425a', btnHi: '#56627e', btnLo: '#1f2537', btnOff: '#1d2230',
  shade: 'rgba(5,6,12,0.86)',
  bezel: '#2c2f38', bezelHi: '#4a4f5c', bezelLo: '#0d0f14',
  ledOn: '#ff8a2a', ledOnG: '#6dff8a', ledOff: '#2a1608',
  phone: '#c8281e', phoneDk: '#5a0e0a', phoneHi: '#f0705a',
  glow: '#ffb347', navy: '#04060d',
};
