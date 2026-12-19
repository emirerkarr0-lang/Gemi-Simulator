import * as T from "three";
export function studio(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-15, 15, 15, -15, 0.1, 300);
  const hemi = new T.HemisphereLight(0xfffaff, 0xbac8f6, 1.64);
  scene.add(hemi);
  const sun = new T.DirectionalLight(0xffe1b4, 2.48);
  sun.position.set(14, 25, 24);
  scene.add(sun);
  const rim = new T.DirectionalLight(0xffdfab, 3.3);
  rim.position.set(-18, 13, -23);
  scene.add(rim);
  const fill = new T.DirectionalLight(0xb0d9ff, 1);
  fill.position.set(14, 4, -15);
  scene.add(fill);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -24,
    right: 24,
    top: 32,
    bottom: -24,
    near: 0.1,
    far: 90,
  });
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.00025;
  let obj,
    center = new T.Vector3(),
    bounds;
  function show(root) {
    if (obj) {
      scene.remove(obj);
      obj.traverse((m) => {
        if (m.isMesh) {
          m.geometry.dispose();
          m.material.map?.dispose();
          m.material.dispose();
        }
      });
    }
    obj = root;
    if (!root) return;
    scene.add(obj);
    obj.traverse((m) => {
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });
    bounds = new T.Box3().setFromObject(obj);
    bounds.getCenter(center);
    center.x = center.z = 0;
    sun.shadow.needsUpdate = true;
  }
  function draw(
    width,
    height,
    angle = 1.06,
    pitch = 0.154,
    zoom = 1,
    thumb = false,
  ) {
    if (!obj) return;
    const aspect = width / height;
    if (width !== canvas.width || height !== canvas.height)
      renderer.setSize(width, height, false);
    cam.position
      .set(
        Math.sin(angle) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(angle) * Math.cos(pitch),
      )
      .multiplyScalar(96)
      .add(center);
    cam.lookAt(center);
    cam.updateMatrixWorld();
    const p = new T.Vector3();
    let min = Infinity,
      max = -Infinity,
      left = Infinity,
      right = -Infinity;
    obj.traverse((m) => {
      if (!m.isMesh) return;
      const pos = m.geometry.attributes.position;
      for (let j = 0; j < pos.count; j += 2) {
        p.fromBufferAttribute(pos, j)
          .applyMatrix4(m.matrixWorld)
          .applyMatrix4(cam.matrixWorldInverse);
        min = Math.min(min, p.y);
        max = Math.max(max, p.y);
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
      }
    });
    const h =
      Math.max(
        (max - min) / (thumb ? 0.91 : 0.763),
        (right - left) / (aspect * (thumb ? 0.94 : 0.8)),
      ) / zoom;
    const x = (left + right) / 2,
      y = (min + max) / 2 + (thumb ? 0 : (aspect < 1 ? 0.055 : -0.023) * h);
    cam.top = y + h / 2;
    cam.bottom = y - h / 2;
    cam.left = x - (h * aspect) / 2;
    cam.right = x + (h * aspect) / 2;
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
  }
  let sea;
  function water(ship, active) {
    if (sea) {
      scene.remove(sea);
      sea.geometry.dispose();
      sea.material.dispose();
      sea = null;
    }
    renderer.clippingPlanes = active
      ? [new T.Plane(new T.Vector3(0, 1, 0), 0.015)]
      : [];
    if (!active) return;
    const multi = [4, 11, 17, 21].includes(ship.id);
    const m = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        beam: { value: ship.B / ship.L },
        multi: { value: multi ? 1 : 0 },
      },
      vertexShader: `varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v;uniform float beam,multi;
  float hash(vec2 p){return fract(sin(dot(p,vec2(12.7,8.3)))*4375.54);}
  float noise(vec2 p){vec2 a=floor(p),b=smoothstep(0.,1.,fract(p));return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);}
  void main(){float z=-v.y;float x=abs(v.x);float n=noise(v*vec2(39.,17.))*.5+noise(v*vec2(130.,50.))*.3+noise(v*vec2(350.,130.))*.2;
  float w=beam*.73*(1.-pow(clamp(z/.91,0.,1.),2.5))*(1.-.34*pow(max(0.,-z/.9),2.));float d=max(mix(x-w,abs(x-.77*beam)-.23*w,multi),abs(z)-.902);
  float shadow=1.-smoothstep(.0,.42,max(d,0.)+.17*n);float wave=abs(d-.022+.17*(n-.5));float foam=(1.-smoothstep(.0,.076,wave))*smoothstep(.28,.70,n);gl_FragColor=vec4(mix(vec3(.006,.052,.085),vec3(.9,.98,1.),foam),max(shadow*.87,foam));}`,
    });
    sea = new T.Mesh(new T.PlaneGeometry(4, 4), m);
    sea.rotation.x = -Math.PI / 2;
    sea.scale.setScalar(ship.L / 2);
    scene.add(sea);
  }
  return {
    draw,
    show,
    water,
    dispose() {
      water(null, false);
      show(null);
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
