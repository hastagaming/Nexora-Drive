import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

export interface QualityPreset {
  label: string;
  pixelRatio: number;
  msaa: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  shadowSize: number;
}

/** Every preset renders into a HalfFloat RGBA (16 bits x 4 channels = 64 bits per pixel) HDR buffer. */
export const QUALITY_PRESETS: readonly QualityPreset[] = [
  { label: "Medium", pixelRatio: 1, msaa: 0, bloomStrength: 0.3, bloomRadius: 0.5, bloomThreshold: 0.95, shadowSize: 1024 },
  { label: "High", pixelRatio: 1.5, msaa: 2, bloomStrength: 0.38, bloomRadius: 0.6, bloomThreshold: 0.92, shadowSize: 2048 },
  { label: "Ultra", pixelRatio: 2, msaa: 4, bloomStrength: 0.45, bloomRadius: 0.7, bloomThreshold: 0.9, shadowSize: 4096 },
];

export class RenderPipeline {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    preset: QualityPreset,
  ) {
    const target = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      samples: preset.msaa,
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      preset.bloomStrength,
      preset.bloomRadius,
      preset.bloomThreshold,
    );
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.setPreset(preset);
  }

  setPreset(preset: QualityPreset): void {
    this.renderer.setPixelRatio(preset.pixelRatio);
    this.composer.setPixelRatio(preset.pixelRatio);
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      target.samples = preset.msaa;
      target.dispose();
    }
    this.bloom.strength = preset.bloomStrength;
    this.bloom.radius = preset.bloomRadius;
    this.bloom.threshold = preset.bloomThreshold;
    this.resize();
  }

  resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }
}