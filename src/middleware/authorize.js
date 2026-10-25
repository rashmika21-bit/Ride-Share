const allowedRoles = new Set(['passenger', 'driver', 'admin']);

function authorize(...roles) {
  if (
    roles.length === 0 ||
    roles.some((role) => typeof role !== 'string' || !allowedRoles.has(role))
  ) {
    throw new Error(
      'Authorization middleware requires valid roles: passenger, driver, or admin'
    );
  }

  return (request, response, next) => {
    if (!request.user) {
      return response.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (!roles.includes(request.user.role)) {
      return response.status(403).json({
        success: false,
        message: 'You do not have permission to access this resource'
      });
    }

    return next();
  };
}

module.exports = authorize;
