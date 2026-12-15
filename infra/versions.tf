terraform {
  required_version = ">= 1.9.0"

  required_providers {
    kind = {
      source  = "tehcyx/kind"
      version = "~> 0.13.0"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.6"
    }
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.1"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }

  # State is stored locally (infra/terraform.tfstate, git-ignored).
  # The environment is ephemeral: it lives on a single machine (a laptop or a
  # CI runner) and is destroyed after use, so there is no state to share.
  # See infra/README.md for how to move to a remote backend.
}
