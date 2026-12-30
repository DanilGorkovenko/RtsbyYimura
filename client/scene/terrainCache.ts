import * as T from 'three'

// The camera has a fixed orientation. Cache the stationary geometry and its
// WebGL depth, so that the moving models can still disappear behind trees.
export class TerrainCache {
  private target = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1),
    colorSpace: T.SRGBColorSpace,
    samples: 2
  })
  private cameraMatrix = new T.Matrix4()
  private projection = new T.Matrix4()
  private size = new T.Vector2()

  constructor(scene: T.Scene) {
    const material = new T.ShaderMaterial({
      uniforms: {
        terrainColor: { value: this.target.texture },
        terrainDepth: { value: this.target.depthTexture }
      },
      vertexShader: `
        varying vec2 pixel;
        void main() {
          pixel = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 pixel;
        uniform sampler2D terrainColor;
        uniform sampler2D terrainDepth;
        void main() {
          gl_FragColor = texture2D(terrainColor, pixel);
          gl_FragDepth = texture2D(terrainDepth, pixel).x;
          #include <colorspace_fragment>
        }
      `,
      depthFunc: T.AlwaysDepth
    })
    const screen = new T.Mesh(new T.PlaneGeometry(2, 2), material)
    screen.frustumCulled = false
    screen.renderOrder = -1
    scene.add(screen)
  }

  invalidate() { this.cameraMatrix.identity() }

  update(renderer: T.WebGLRenderer, terrain: T.Scene, camera: T.Camera) {
    const { x, y } = renderer.getDrawingBufferSize(this.size)
    if (this.cameraMatrix.equals(camera.matrixWorld) && this.projection.equals(camera.projectionMatrix)
        && this.target.width === x && this.target.height === y) return
    this.cameraMatrix.copy(camera.matrixWorld)
    this.projection.copy(camera.projectionMatrix)
    this.target.setSize(x, y)
    renderer.setRenderTarget(this.target)
    renderer.render(terrain, camera)
    renderer.setRenderTarget(null)
  }

  dispose() {
    this.target.dispose()
  }
}
