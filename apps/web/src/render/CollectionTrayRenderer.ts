import {
  Mesh,
  OrthographicCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { GameController } from '../game/GameController';
import { collectionLayout } from './collectionLayout';
import { createBallMaterial } from './BallMaterial';
import { createBallTexture } from './textures/ballTexture';

/** Calha em cena própria: não muda câmera, escala ou geometria da mesa. */
export class CollectionTrayRenderer {
  private readonly renderer = new WebGLRenderer({ alpha: true, antialias: true });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(0, 1, 1, 0, 1, 1000);
  private readonly geometry = new SphereGeometry(1, 32, 24);
  private readonly balls: Mesh<SphereGeometry, ReturnType<typeof createBallMaterial>>[] = [];
  private width = 1;
  private height = 1;

  constructor(
    host: HTMLElement,
    private readonly horizontal: boolean,
  ) {
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    host.appendChild(this.renderer.domElement);
    this.camera.position.z = 200;
    // Resolução menor apenas na calha; shader e pigmentos idênticos aos da mesa.
    for (let id = 1; id <= 15; id++) {
      const ball = new Mesh(this.geometry, createBallMaterial(createBallTexture(id, 1, 256)));
      ball.name = `collected-ball-${id}`;
      ball.visible = false;
      this.balls.push(ball);
      this.scene.add(ball);
    }
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setSize(this.width, this.height);
    this.camera.right = this.width;
    this.camera.top = this.height;
    this.camera.updateProjectionMatrix();
  }

  render(game: GameController, reducedMotion: boolean): void {
    for (const mesh of this.balls) mesh.visible = false;
    for (const pose of collectionLayout(
      game.collection,
      this.width,
      this.height,
      this.horizontal,
      reducedMotion,
    )) {
      const mesh = this.balls[pose.ballId - 1];
      if (!mesh || game.balls[pose.ballId]?.active) continue;
      mesh.visible = true;
      mesh.scale.setScalar(pose.radius);
      mesh.position.set(pose.x, pose.y, 0);
      mesh.rotation.set(0, Math.PI / 2, pose.roll);
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.geometry.dispose();
    for (const ball of this.balls) {
      ball.material.uniforms.ballMap!.value.dispose();
      ball.material.dispose();
    }
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
