{
  description = "gg - spec driven development tool";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      # The files the dependencies are installed from: only they change the dependencies.
      manifest = nixpkgs.lib.fileset.toSource {
        root = ./.;
        fileset = nixpkgs.lib.fileset.unions [
          ./package.json
          ./bun.lock
        ];
      };
    in
    {
      packages = forAllSystems (pkgs: rec {
        # The dependencies bun.lock locks, for every platform, so that one hash holds on all.
        dependencies = pkgs.stdenvNoCC.mkDerivation {
          name = "gg-dependencies";
          src = manifest;
          nativeBuildInputs = [ pkgs.bun ];
          dontConfigure = true;
          dontFixup = true;
          buildPhase = ''
            export HOME=$TMPDIR
            bun install --frozen-lockfile --production --ignore-scripts --no-progress --no-cache --os='*' --cpu='*'
          '';
          installPhase = ''
            mkdir -p $out
            cp -R node_modules $out/node_modules
          '';
          outputHashMode = "recursive";
          outputHashAlgo = "sha256";
          outputHash = "sha256-qsO5/n8snhqAhjzW9vPJJKxJqbo1zNzoKuZiSdvT1PI=";
        };

        # The gg binary: the typescript src compiled, with bun, into one executable.
        default = pkgs.stdenvNoCC.mkDerivation {
          pname = "gg";
          version = "0.1.0";
          src = self;
          nativeBuildInputs = [ pkgs.bun ];
          dontConfigure = true;
          # A compiled executable carries its program after its code: stripping it loses it.
          dontStrip = true;
          dontFixup = true;
          buildPhase = ''
            export HOME=$TMPDIR
            cp -R ${dependencies}/node_modules node_modules
            chmod -R u+w node_modules
            bun build --compile src/main.ts --outfile gg
          '';
          installPhase = ''
            mkdir -p $out/bin
            cp gg $out/bin/gg
          '';
        };
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            bun
            nodejs
            gnumake
          ];
        };
      });
    };
}
